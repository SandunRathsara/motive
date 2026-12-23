import { Directory, File, Paths } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';
import { recordDirectoryModule } from '@/lib/native/record-directory';
import { deviceAdapters } from './device';

jest.mock('expo-file-system', () => ({
  Directory: jest.fn(() => ({ create: jest.fn(), delete: jest.fn(), move: jest.fn(), list: jest.fn(() => []) })),
  File: jest.fn(() => ({ copy: jest.fn(), delete: jest.fn(), move: jest.fn() })),
  Paths: { info: jest.fn(() => ({ exists: false, isDirectory: null })) },
}));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@/lib/native/record-directory', () => ({ recordDirectoryModule: jest.fn() }));

const root = 'file:///sandbox/Library/Application%20Support/Motive';
const native = {
  directory: jest.fn(async () => `${root}/`),
  prepareDirectory: jest.fn(async () => {}),
  directoryExists: jest.fn(async () => true),
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(recordDirectoryModule).mockReturnValue(native);
  // Clearing keeps implementations, so `listing` would otherwise outlive its test.
  jest.mocked(Directory).mockImplementation(() => (
    { create: jest.fn(), delete: jest.fn(), move: jest.fn(), list: jest.fn(() => []) } as unknown as Directory));
});

test('default wiring reapplies native backup exclusion and reserves durable child directories', async () => {
  const { storage } = await deviceAdapters();
  await storage.prepare();
  await storage.prepare();
  expect(storage.root).toBe(root);
  expect(native.prepareDirectory).toHaveBeenCalledTimes(2);
  expect(Directory).toHaveBeenCalledWith(root, 'photos');
  expect(Directory).toHaveBeenCalledWith(root, 'export-staging');
});

test('backup-exclusion failure is not silently ignored', async () => {
  native.prepareDirectory.mockRejectedValueOnce(new Error('attribute failure'));
  const { storage } = await deviceAdapters();
  await expect(storage.prepare()).rejects.toThrow('attribute failure');
  expect(Directory).not.toHaveBeenCalled();
});

test('erasure verification uses the native check and propagates permission errors', async () => {
  const { storage } = await deviceAdapters();
  native.directoryExists.mockRejectedValueOnce(new Error('permission denied'));
  await expect(storage.exists(root)).rejects.toThrow('permission denied');
  expect(Paths.info).not.toHaveBeenCalled();
});

test('database opener explicitly supplies the Application Support directory and a new connection', async () => {
  const closeAsync = jest.fn(async () => {});
  jest.mocked(openDatabaseAsync).mockResolvedValue({ closeAsync } as unknown as Awaited<ReturnType<typeof openDatabaseAsync>>);
  const adapters = await deviceAdapters();
  const db = await adapters.openDatabase(root, 'record.sqlite');
  expect(openDatabaseAsync).toHaveBeenCalledWith('record.sqlite', { useNewConnection: true }, root);
  await db.close();
  expect(closeAsync).toHaveBeenCalledTimes(1);
});

test('file deletion is idempotent and deletes whole directories when present', async () => {
  const { storage } = await deviceAdapters();
  await storage.remove(root);
  expect(Directory).not.toHaveBeenCalled();
  jest.mocked(Paths.info).mockReturnValueOnce({ exists: true, isDirectory: true });
  await storage.remove(root);
  expect(Directory).toHaveBeenCalledWith(root);
  jest.mocked(Paths.info).mockReturnValueOnce({ exists: true, isDirectory: false });
  await storage.remove(`${root}/record.sqlite-wal`);
  expect(File).toHaveBeenCalledWith(`${root}/record.sqlite-wal`);
});

test('same-parent erasure moves the directory without overwrite; snapshot replacement opts in', async () => {
  const { storage } = await deviceAdapters();
  jest.mocked(Paths.info).mockReturnValueOnce({ exists: true, isDirectory: true });
  await storage.move(root, `${root}.erasing`);
  expect(Directory).toHaveBeenNthCalledWith(1, root);
  expect(Directory).toHaveBeenNthCalledWith(2, `${root}.erasing`);
  expect(jest.mocked(Directory).mock.results[0].value.move).toHaveBeenCalledWith(expect.anything(), { overwrite: false });
  await storage.move(`${root}/snapshot.tmp`, `${root}/snapshot`, true);
  expect(jest.mocked(File).mock.results[0].value.move).toHaveBeenCalledWith(expect.anything(), { overwrite: true });
});

test('Paths.info false is not trusted when a pending erasure parent cannot be listed', async () => {
  const { storage } = await deviceAdapters();
  jest.mocked(Directory).mockImplementationOnce(() => ({ list: () => { throw new Error('permission denied'); } }) as unknown as Directory);
  await expect(storage.exists(`${root}.erasing`)).rejects.toThrow('permission denied');
});

/** What each directory lists; one that isn't here can't be read. */
const listing = (tree: Record<string, string[]>) => {
  jest.mocked(Directory).mockImplementation(((path: string) => ({
    list: () => {
      if (!tree[path]) throw new Error('cannot list');
      return tree[path].map((uri) => ({ uri }));
    },
  })) as unknown as (...args: ConstructorParameters<typeof Directory>) => Directory);
};
const support = root.slice(0, root.lastIndexOf('/'));
const library = support.slice(0, support.lastIndexOf('/'));

test('a new install without Application Support has nothing left to erase, so the record can open', async () => {
  listing({ [library]: [`${library}/Caches/`] });
  const { storage } = await deviceAdapters();
  expect(await storage.exists(`${root}.erasing`)).toBe(false);
});

test('an unfinished erase is found by listing when iOS says it is not there, whichever way it spells the path', async () => {
  listing({ [library]: [`${support}/`], [support]: [`${support.replace('file://', 'file:///private')}/Motive.erasing/`] });
  const { storage } = await deviceAdapters();
  expect(await storage.exists(`${root}.erasing`)).toBe(true);
  // A name that only ends the same way is another file.
  listing({ [library]: [`${support}/`], [support]: [`${support}/Old-Motive.erasing`] });
  expect(await storage.exists(`${root}.erasing`)).toBe(false);
});

test('files inside a record that was never created do not exist', async () => {
  native.directoryExists.mockResolvedValueOnce(false);
  listing({});
  const { storage } = await deviceAdapters();
  expect(await storage.exists(`${root}/record.sqlite`)).toBe(false);
});

test('statements reach SQLite with their parameters, and a failed one rolls its transaction back', async () => {
  const device = { execAsync: jest.fn(async () => {}), runAsync: jest.fn(async () => { throw new Error('disk full'); }), getFirstAsync: jest.fn(async () => null), getAllAsync: jest.fn(async () => [{ id: 'a' }]) };
  jest.mocked(openDatabaseAsync).mockResolvedValue(device as unknown as Awaited<ReturnType<typeof openDatabaseAsync>>);
  const db = await (await deviceAdapters()).openDatabase(root, 'record.sqlite');
  expect(await db.getFirst('SELECT 1 WHERE 1 = ?', [2])).toBeNull();
  expect(await db.getAll('SELECT id FROM x WHERE id = ?', ['a'])).toEqual([{ id: 'a' }]);
  expect(device.getFirstAsync).toHaveBeenCalledWith('SELECT 1 WHERE 1 = ?', [2]);
  expect(device.getAllAsync).toHaveBeenCalledWith('SELECT id FROM x WHERE id = ?', ['a']);
  await expect(db.transaction((tx) => tx.run('DELETE FROM x WHERE id = ?', ['a']))).rejects.toThrow('disk full');
  expect(device.runAsync).toHaveBeenCalledWith('DELETE FROM x WHERE id = ?', ['a']);
  expect(device.execAsync.mock.calls).toEqual([['BEGIN IMMEDIATE'], ['ROLLBACK']]);
});

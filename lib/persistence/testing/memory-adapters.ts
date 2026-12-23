/** Test-only adapter: never import this module from production source. */
import type { SqlExecutor } from '../executor';
import type { RecordAdapters } from '../record';

/** Record adapters over one open database and in-memory files, so the app's own opener reaches a record the test holds. */
export function memoryAdapters(db: SqlExecutor): RecordAdapters {
  const root = 'file:///record';
  const files = new Map<string, string>([[root, '']]);
  const under = (path: string) => [...files.keys()].filter((file) => file === path || file.startsWith(`${path}/`));
  return {
    // The test closes the database; the app may reopen it any number of times.
    openDatabase: async () => ({ ...db, close: async () => {} }),
    storage: {
      root,
      prepare: async () => { files.set(root, ''); },
      exists: async (path) => files.has(path),
      remove: async (path) => { for (const file of under(path)) files.delete(file); },
      copy: async (from, to) => { files.set(to, files.get(from) ?? ''); },
      move: async (from, to) => { for (const file of under(from)) { files.set(to + file.slice(from.length), files.get(file)!); files.delete(file); } },
      readText: async (path) => files.get(path) ?? '',
      writeText: async (path, value) => { files.set(path, value); },
    },
  };
}

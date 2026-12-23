import { ImageManipulator } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { photos, temporaryPhotoRoots } from './photos';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) => parts.map((part) => typeof part === 'string' ? part : part.uri).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get exists() { return mockFiles.has(this.uri); }
    async bytes() { return mockFiles.get(this.uri); }
    async base64() { return Buffer.from(mockFiles.get(this.uri)!).toString('base64'); }
    async write(bytes: Uint8Array) { mockFiles.set(this.uri, bytes); }
    delete() { mockFiles.delete(this.uri); }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
    private inside() { return [...mockFiles.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)); }
    get exists() { return this.inside().length > 0; }
    list() { return this.inside().map((uri) => new File(uri)); }
    delete() { for (const uri of this.inside()) mockFiles.delete(uri); }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } };
});
jest.mock('expo-image-picker', () => ({ requestCameraPermissionsAsync: jest.fn(), launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('@/lib/persistence', () => ({ recordStorage: async () => ({ root: 'file:///record' }) }));

const picture = [0xff, 0xda, 0, 2, 0x12, 0xff, 0xd9];
const exifSegment = [0xff, 0xe1, 0, 4, 0x47, 0x50];
const jpeg = (padding = 0) => Uint8Array.from([0xff, 0xd8, ...exifSegment, ...picture.slice(0, 5), ...new Array<number>(padding).fill(0), ...picture.slice(5)]);
const pickedUri = 'file:///cache/ImagePicker/picked.jpg';
const asset = (width: number, height: number, exif: Record<string, unknown> | null = null) => ({ canceled: false as const, assets: [{ uri: pickedUri, width, height, exif }] });

/** Renders at the source size until resized, keeping the ratio; every save writes a temporary file. */
function mockImage(source: { width: number; height: number }, saves: Uint8Array[] = [jpeg()]) {
  let size = source;
  let saveCount = 0;
  const release = jest.fn();
  const saveAsync = jest.fn(async () => {
    const uri = `file:///cache/ImageManipulator/${saveCount}.jpg`;
    mockFiles.set(uri, saves[Math.min(saveCount++, saves.length - 1)]);
    return { uri, ...size };
  });
  const context = {
    resize: jest.fn((to: { width?: number; height?: number }): unknown => {
      const ratio = size.width / size.height;
      size = to.width ? { width: to.width, height: to.width / ratio } : { width: to.height! * ratio, height: to.height! };
      return context;
    }),
    renderAsync: jest.fn(async () => ({ ...size, saveAsync, release })),
    release,
  };
  jest.mocked(ImageManipulator.manipulate).mockReturnValue(context as unknown as ReturnType<typeof ImageManipulator.manipulate>);
  return { context, saveAsync };
}
const temporaryFiles = () => [...mockFiles.keys()].filter((uri) => temporaryPhotoRoots().some((root) => uri.startsWith(`${root}/`)));

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockFiles.set(pickedUri, jpeg());
});

test('the launch sweep removes orphaned photos and temporary files, and keeps drafts', async () => {
  mockFiles.set('file:///record/photos/kept.jpg', jpeg());
  mockFiles.set('file:///record/photos/orphan.jpg', jpeg());
  mockFiles.set('file:///record/record.sqlite', jpeg());
  // A fresh launch: once a photo was picked, a sweep leaves the libraries' files alone.
  let launch!: typeof photos;
  jest.isolateModules(() => { launch = jest.requireActual<{ photos: typeof photos }>('./photos').photos; });
  await launch.sweep(new Set(['kept.jpg']));
  expect([...mockFiles.keys()]).toEqual(['file:///record/photos/kept.jpg', 'file:///record/record.sqlite']);
});

test('temporary roots are the two library caches', () => {
  expect(temporaryPhotoRoots()).toEqual(['file:///cache/ImagePicker', 'file:///cache/ImageManipulator']);
});

test('a library photo carries its taken time; a camera photo never reads EXIF', async () => {
  const exif = { DateTimeOriginal: '2026:11:08 13:00:00', OffsetTimeOriginal: '+00:00', GPSLatitude: 6.9 };
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue(asset(100, 50, exif));
  expect(await photos.choosePhoto()).toEqual({ uri: pickedUri, width: 100, height: 50, takenAt: Date.UTC(2026, 10, 8, 13) });
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue(asset(100, 50, exif));
  expect(await photos.takePhoto()).toMatchObject({ takenAt: null });
  expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith(expect.objectContaining({ exif: false }));
});

test('cancelling is null; a refusal and a missing camera are typed', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
  expect(await photos.choosePhoto()).toBeNull();
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({ granted: false } as ImagePicker.CameraPermissionResponse);
  await expect(photos.takePhoto()).rejects.toMatchObject({ code: 'cameraDenied' });
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  jest.mocked(ImagePicker.launchCameraAsync).mockRejectedValue(new Error('private native path'));
  await expect(photos.takePhoto()).rejects.toMatchObject({ code: 'cameraUnavailable', message: 'cameraUnavailable' });
});

test.each<[string, { width: number; height: number }, { width: number; height: number }, object[]]>([
  ['landscape', { width: 4032, height: 3024 }, { width: 4032, height: 3024 }, [{ width: 1568 }]],
  ['portrait', { width: 3024, height: 4032 }, { width: 3024, height: 4032 }, [{ height: 1568 }]],
  ['small photos are not enlarged', { width: 800, height: 600 }, { width: 800, height: 600 }, []],
  ['an unknown size is measured first', { width: 0, height: 0 }, { width: 4032, height: 3024 }, [{ width: 1568 }]],
])('store resizes by the longest edge: %s', async (_name, reported, actual, resizes) => {
  const { context } = mockImage(actual);
  await photos.store({ uri: pickedUri, ...reported, takenAt: null }, 'draft-1');
  expect(context.resize.mock.calls.map(([size]) => size)).toEqual(resizes);
});

test('store keeps one copy without metadata and removes every temporary file', async () => {
  mockImage({ width: 100, height: 50 });
  expect(await photos.store({ uri: pickedUri, width: 100, height: 50, takenAt: null }, 'draft-1')).toBe('draft-1.jpg');
  expect([...mockFiles.keys()]).toEqual(['file:///record/photos/draft-1.jpg']);
  expect([...mockFiles.get('file:///record/photos/draft-1.jpg')!]).toEqual([0xff, 0xd8, ...picture]);
  expect(await photos.readBase64('draft-1.jpg')).toBe(Buffer.from([0xff, 0xd8, ...picture]).toString('base64'));
  // A sweep that listed the drafts before this capture must not take its photo.
  await photos.sweep(new Set());
  expect(await photos.uri('draft-1.jpg')).toBe('file:///record/photos/draft-1.jpg');
  await photos.remove('draft-1.jpg');
  await photos.remove('draft-1.jpg');
  expect(await photos.readBase64('draft-1.jpg')).toBeNull();
  expect(await photos.uri('draft-1.jpg')).toBeNull();
});

test('store lowers the quality until the file fits, and fails cleanly when it never does', async () => {
  const large = jpeg(1_500_000);
  const { saveAsync } = mockImage({ width: 100, height: 50 }, [large, jpeg()]);
  await photos.store({ uri: pickedUri, width: 100, height: 50, takenAt: null }, 'draft-2');
  expect(saveAsync.mock.calls).toHaveLength(2);
  expect(temporaryFiles()).toEqual([]);

  mockFiles.set(pickedUri, jpeg());
  mockImage({ width: 100, height: 50 }, [large]);
  await expect(photos.store({ uri: pickedUri, width: 100, height: 50, takenAt: null }, 'draft-3')).rejects.toMatchObject({ code: 'photoFailed' });
  expect(temporaryFiles()).toEqual([]);
  expect(await photos.uri('draft-3.jpg')).toBeNull();
});

test('a reference can never leave the photos directory', async () => {
  await expect(photos.readBase64('../record.sqlite')).rejects.toMatchObject({ code: 'photoFailed' });
  await expect(photos.remove('../record.sqlite')).rejects.toMatchObject({ code: 'photoFailed' });
});

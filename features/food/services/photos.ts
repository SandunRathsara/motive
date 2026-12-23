import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { photoFormat } from '@/lib/contracts/ai-proxy';
import { recordStorage } from '@/lib/persistence';
import { FoodError } from '../food.errors';
import { takenTimeFromExif } from '../food.exif';
import { photoRefSchema } from '../food.schemas';
import { stripJpegMetadata } from './jpeg';

/** A photo still in the picker's temporary files, metadata included; `store` or the next sweep removes it. */
export interface PickedPhoto { uri: string; width: number; height: number; takenAt: number | null }

/** Tried in order until the file fits; at this size the first nearly always does. */
const qualities = [photoFormat.jpegQuality, 0.6, 0.4, 0.2];

/** Set by the first pick, so a launch sweep still running can't take the files of a new capture. */
let capturing = false;
const storedThisLaunch = new Set<string>();

/** Where the two image libraries leave their copies, which still hold EXIF and location. */
export function temporaryPhotoRoots(): string[] {
  return ['ImagePicker', 'ImageManipulator'].map((name) => new Directory(Paths.cache, name).uri.replace(/\/$/, ''));
}

async function photoFile(ref: string): Promise<File> {
  return new File((await recordStorage()).root, 'photos', photoRefSchema.parse(ref));
}
function removeQuietly(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch { /* The next launch sweep removes the whole temporary directory. */ }
}
function picked(result: ImagePicker.ImagePickerResult, readTakenTime: boolean): PickedPhoto | null {
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  return { uri: asset.uri, width: asset.width, height: asset.height, takenAt: readTakenTime ? takenTimeFromExif(asset.exif) : null };
}
/** Null when it already fits: photos are never enlarged. */
function fit({ width, height }: { width: number; height: number }): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= photoFormat.longEdgePx) return null;
  return width >= height ? { width: photoFormat.longEdgePx } : { height: photoFormat.longEdgePx };
}

/** Re-encodes to the one stored and sent size, without metadata. Adds every file it creates to `temporary`. */
async function encode(photo: PickedPhoto, temporary: string[]): Promise<Uint8Array> {
  const context = ImageManipulator.manipulate(photo.uri);
  try {
    const first = fit(photo);
    let image = await (first ? context.resize(first) : context).renderAsync();
    try {
      // The picker can report 0 × 0; only the rendered size is certain.
      const second = fit(image);
      if (second) {
        const oversized = image;
        image = await context.resize(second).renderAsync();
        oversized.release();
      }
      for (const compress of qualities) {
        const saved = await image.saveAsync({ compress, format: SaveFormat.JPEG });
        temporary.push(saved.uri);
        const bytes = stripJpegMetadata(await new File(saved.uri).bytes());
        if (bytes.length <= photoFormat.maxBytes) return bytes;
      }
    } finally { image.release(); }
  } finally { context.release(); }
  throw new FoodError('photoFailed');
}

export const photos = {
  /** Null when cancelled. */
  async takePhoto(): Promise<PickedPhoto | null> {
    capturing = true;
    let granted: boolean;
    try { ({ granted } = await ImagePicker.requestCameraPermissionsAsync()); } catch { throw new FoodError('cameraUnavailable'); }
    if (!granted) throw new FoodError('cameraDenied');
    try {
      return picked(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], exif: false, quality: 1 }), false);
    } catch { throw new FoodError('cameraUnavailable'); }
  },
  /** Null when cancelled. The system picker runs out of process, so it needs no permission. */
  async choosePhoto(): Promise<PickedPhoto | null> {
    capturing = true;
    try {
      return picked(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], exif: true, quality: 1 }), true);
    } catch { throw new FoodError('photoFailed'); }
  },
  /** Writes the draft's one copy and returns its reference. The temporary files are gone either way. */
  async store(photo: PickedPhoto, draftId: string): Promise<string> {
    const temporary = [photo.uri];
    try {
      const ref = photoRefSchema.parse(`${draftId}.jpg`);
      const bytes = await encode(photo, temporary);
      storedThisLaunch.add(ref);
      await (await photoFile(ref)).write(bytes);
      return ref;
    } catch {
      // Native messages hold file paths; only the code leaves this module.
      throw new FoodError('photoFailed');
    } finally { temporary.forEach(removeQuietly); }
  },
  /** Null when the file is gone. */
  async readBase64(ref: string): Promise<string | null> {
    try {
      const file = await photoFile(ref);
      return file.exists ? await file.base64() : null;
    } catch { throw new FoodError('photoFailed'); }
  },
  /** For display; null when the file is gone. */
  async uri(ref: string): Promise<string | null> {
    try {
      const file = await photoFile(ref);
      return file.exists ? file.uri : null;
    } catch { return null; }
  },
  /** Rejects when the file may still be there, so the caller keeps the reference or leaves it to the sweep. */
  async remove(ref: string): Promise<void> {
    try {
      const file = await photoFile(ref);
      if (file.exists) file.delete();
      storedThisLaunch.delete(ref);
    } catch { throw new FoodError('photoFailed'); }
  },
  /** Launch cleanup: photos no draft in `keep` refers to, and the libraries' temporary files. */
  async sweep(keep: ReadonlySet<string>): Promise<void> {
    const directory = new Directory((await recordStorage()).root, 'photos');
    let failed = false;
    const attempt = (work: () => void) => { try { work(); } catch { failed = true; } };
    attempt(() => {
      if (!directory.exists) return;
      for (const entry of directory.list()) {
        if (!keep.has(entry.name) && !storedThisLaunch.has(entry.name)) attempt(() => entry.delete());
      }
    });
    if (!capturing) {
      for (const root of temporaryPhotoRoots()) {
        attempt(() => {
          const temporary = new Directory(root);
          if (temporary.exists) temporary.delete();
        });
      }
    }
    if (failed) throw new FoodError('photoFailed');
  },
};
export type PhotoStore = typeof photos;

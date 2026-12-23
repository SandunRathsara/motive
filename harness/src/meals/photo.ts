import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { photoFormat } from '../contract';
import { HarnessStop } from '../files';
import type { MealSet } from './meal-set';

const qualitySteps = [photoFormat.jpegQuality, 0.7, 0.6, 0.5, 0.4, 0.3].map((quality) => Math.round(quality * 100));

/** The photo as the app would send it: upright, at most `longEdgePx`, within `maxBytes`, no EXIF or location. */
export async function preparePhoto(file: string): Promise<Buffer> {
  if (!existsSync(file)) throw new HarnessStop(`Missing photo: ${file}`);
  if (!/\.heic$/i.test(file)) return encode(file);
  if (process.platform !== 'darwin') throw new HarnessStop(`${file} is HEIC, which only macOS can convert here. Export it as JPEG.`);
  const directory = mkdtempSync(path.join(tmpdir(), 'motive-photo-'));
  try {
    const converted = path.join(directory, 'photo.jpg');
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', 'best', file, '--out', converted], { stdio: 'ignore' });
    return await encode(converted);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function encode(file: string): Promise<Buffer> {
  for (const quality of qualitySteps) {
    // sharp drops all metadata unless asked to keep it.
    const jpeg = await sharp(file).autoOrient()
      .resize({ width: photoFormat.longEdgePx, height: photoFormat.longEdgePx, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality }).toBuffer();
    if (jpeg.byteLength > photoFormat.maxBytes) continue;
    const { exif, xmp, iptc } = await sharp(jpeg).metadata();
    if (exif || xmp || iptc) throw new Error(`Metadata survived re-encoding: ${file}`);
    return jpeg;
  }
  throw new HarnessStop(`${file} is still over ${photoFormat.maxBytes} bytes at the lowest quality`);
}

export async function preparePhotos(mealSet: MealSet, directory: string): Promise<Map<string, Buffer>> {
  const photos = new Map<string, Buffer>();
  for (const meal of mealSet.meals) photos.set(meal.id, await preparePhoto(path.join(directory, meal.photo)));
  return photos;
}

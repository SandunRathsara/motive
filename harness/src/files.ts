import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** An expected stop with a message for the owner; anything else is a bug and keeps its stack. */
export class HarnessStop extends Error {
  constructor(message: string) { super(message); this.name = 'HarnessStop'; }
}

/** Real meals, answers and keys never live in a Git checkout. Returns the absolute path. */
export function outsideGit(target: string, label: string): string {
  const absolute = path.resolve(target);
  let existing = absolute;
  while (!existsSync(existing)) existing = path.dirname(existing);
  for (let directory = realpathSync(existing); ; directory = path.dirname(directory)) {
    if (existsSync(path.join(directory, '.git'))) throw new HarnessStop(`${label} must be outside a Git repository, but ${absolute} is inside ${directory}`);
    if (path.dirname(directory) === directory) return absolute;
  }
}

export function readJson<Schema extends z.ZodType>(file: string, schema: Schema): z.infer<Schema> {
  if (!existsSync(file)) throw new HarnessStop(`Missing file: ${file}`);
  let value: unknown;
  try { value = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new HarnessStop(`Not valid JSON: ${file}`); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HarnessStop(`${file} is not valid:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export function writeJson(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

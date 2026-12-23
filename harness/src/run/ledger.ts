import { appendFileSync, existsSync, mkdirSync, readFileSync, truncateSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { HarnessStop, outsideGit } from '../files';

/** The dev Worker's one-off cap is $25; the harness stops itself below it. */
export const devCapUsd = 25;
export const defaultStopUsd = 24;
/** Charged before a call and kept whenever its real cost is unknown: well above any call's worst case. */
export const worstCaseUsd = { recognition: 0.25, coaching: 0.15 } as const;

const entrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reserve'), id: z.number().int().positive(), usd: z.number().positive() }).strict(),
  z.object({ type: z.literal('settle'), id: z.number().int().positive(), usd: z.number().nonnegative() }).strict(),
]);

/** Complete lines of an append-only JSONL file. A line cut off by a crash is removed so later appends stay valid. */
export function readJsonLines<Schema extends z.ZodType>(file: string, schema: Schema): z.infer<Schema>[] {
  if (!existsSync(file)) return [];
  const bytes = readFileSync(file);
  const complete = bytes.lastIndexOf(0x0a) + 1;
  if (complete < bytes.length) truncateSync(file, complete);
  return bytes.subarray(0, complete).toString('utf8').split('\n').filter(Boolean).map((line, index) => {
    try { return schema.parse(JSON.parse(line)); } catch { throw new HarnessStop(`${file} line ${index + 1} is damaged`); }
  });
}

export const appendJsonLine = (file: string, value: unknown): void => appendFileSync(file, `${JSON.stringify(value)}\n`, { mode: 0o600 });

/** One spend ledger for every run directory, because the $25 is one-off. Holds amounts only. */
export class Ledger {
  private readonly amounts = new Map<number, number>();

  constructor(private readonly file: string, private readonly stopUsd: number = defaultStopUsd) {
    if (!(stopUsd > 0 && stopUsd < devCapUsd)) throw new HarnessStop(`The budget must be above $0 and below $${devCapUsd}`);
    outsideGit(file, 'The spend ledger');
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // A reservation nobody settled (a crash mid-call) stays charged in full.
    for (const entry of readJsonLines(file, entrySchema)) this.amounts.set(entry.id, entry.usd);
  }

  get spentUsd(): number { return [...this.amounts.values()].reduce((sum, usd) => sum + usd, 0); }

  reserve(usd: number): number {
    if (this.spentUsd + usd > this.stopUsd) throw new HarnessStop(`Budget stop: $${this.spentUsd.toFixed(2)} spent, and the next call could cross $${this.stopUsd.toFixed(2)}`);
    const id = Math.max(0, ...this.amounts.keys()) + 1;
    appendJsonLine(this.file, { type: 'reserve', id, usd });
    this.amounts.set(id, usd);
    return id;
  }

  settle(id: number, usd: number): void {
    appendJsonLine(this.file, { type: 'settle', id, usd });
    this.amounts.set(id, usd);
  }
}

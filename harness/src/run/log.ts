import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { coachingResponseSchema, providerSchema, recognitionResponseSchema, usageSchema, type Provider } from '../contract';
import { HarnessStop, outsideGit, readJson, writeJson } from '../files';
import { appendJsonLine, readJsonLines } from './ledger';

/** Failures that count against a provider. */
export const scoredErrors = ['timeout', 'refusal', 'invalidOutput'] as const;
export type ScoredError = typeof scoredErrors[number];
export const isScoredError = (code: string): code is ScoredError => (scoredErrors as readonly string[]).includes(code);

/** Rate limits, bad keys and outages say nothing about a model. The call is made again, and the report counts the outage. */
export const outageErrors = ['upstream', 'fdcUnavailable'] as const;
export type OutageError = typeof outageErrors[number];
export const isOutageError = (code: string): code is OutageError => (outageErrors as readonly string[]).includes(code);

export const inputKinds = ['photo', 'sentence'] as const;
export type InputKind = typeof inputKinds[number];

const outcome = <Response extends z.ZodType>(response: Response) => z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), response }).strict(),
  z.object({ ok: z.literal(false), error: z.enum(scoredErrors) }).strict(),
]);
const call = { key: z.string(), at: z.iso.datetime(), provider: providerSchema, latencyMs: z.number().nonnegative(), usage: usageSchema.nullable() };
const capture = { mealId: z.string(), input: z.enum(inputKinds) };

export const runEntrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('recognition'), ...call, ...capture, run: z.number().int().positive(), outcome: outcome(recognitionResponseSchema) }).strict(),
  /** `itemIndex` is the item of run 1's answer that the correction sentence was applied to. */
  z.object({ type: z.literal('correction'), ...call, ...capture, itemIndex: z.number().int().nonnegative(), outcome: outcome(recognitionResponseSchema) }).strict(),
  z.object({ type: z.literal('coaching'), ...call, fixtureId: z.string(), outcome: outcome(coachingResponseSchema) }).strict(),
  z.object({ type: z.literal('outage'), key: z.string(), at: z.iso.datetime(), provider: providerSchema, error: z.enum(outageErrors) }).strict(),
]);
export type RunEntry = z.infer<typeof runEntrySchema>;
export type RecognitionEntry = Extract<RunEntry, { type: 'recognition' }>;
export type CorrectionEntry = Extract<RunEntry, { type: 'correction' }>;
export type CoachingEntry = Extract<RunEntry, { type: 'coaching' }>;

export const recognitionKey = (provider: Provider, mealId: string, input: InputKind, run: number) => `recognition/${provider}/${mealId}/${input}/${run}`;
export const correctionKey = (provider: Provider, mealId: string, input: InputKind) => `correction/${provider}/${mealId}/${input}`;
export const coachingKey = (provider: Provider, fixtureId: string) => `coaching/${provider}/${fixtureId}`;

/** Finished calls, one JSON line each. Requests, headers, signatures and keys are never written. */
export class RunLog {
  private readonly byKey = new Map<string, RunEntry>();

  constructor(private readonly file: string) {
    for (const entry of readJsonLines(file, runEntrySchema)) this.byKey.set(entry.key, entry);
  }

  get entries(): RunEntry[] { return [...this.byKey.values()]; }
  get(key: string): RunEntry | undefined { return this.byKey.get(key); }
  addOutage(callKey: string, provider: Provider, error: OutageError): void {
    const at = new Date().toISOString();
    this.add({ type: 'outage', key: `outage/${callKey}/${at}`, at, provider, error });
  }
  add(entry: RunEntry): void {
    appendJsonLine(this.file, entry);
    this.byKey.set(entry.key, entry);
  }
}

const manifestSchema = z.object({
  version: z.literal(1),
  worker: z.string().optional(),
  mealSet: z.string().optional(),
  photos: z.string().optional(),
  fixtures: z.string().optional(),
}).strict();
type Pins = Omit<z.infer<typeof manifestSchema>, 'version'>;

export const hashOf = (parts: Iterable<string | Uint8Array>): string => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(createHash('sha256').update(part).digest());
  return hash.digest('hex');
};

export const runFiles = (directory: string) => ({
  log: path.join(directory, 'runs.jsonl'),
  manifest: path.join(directory, 'manifest.json'),
  adjudications: path.join(directory, 'adjudications.json'),
  unplaced: path.join(directory, 'unplaced-names.json'),
  ratings: path.join(directory, 'ratings.json'),
  report: path.join(directory, 'report.md'),
  amendment: path.join(directory, 'ai-1-amendment-draft.md'),
});

export function openRunDirectory(directory: string): string {
  const absolute = outsideGit(directory, 'The run directory');
  mkdirSync(absolute, { recursive: true, mode: 0o700 });
  return absolute;
}

/** A run directory holds one set of inputs. Resuming with anything different is refused, never mixed. */
export function pinInputs(directory: string, pins: Pins): void {
  const file = runFiles(directory).manifest;
  const saved: Pins = existsSync(file) ? readJson(file, manifestSchema) : {};
  for (const name of ['worker', 'mealSet', 'photos', 'fixtures'] as const) {
    if (pins[name] !== undefined && saved[name] !== undefined && pins[name] !== saved[name]) throw new HarnessStop(`The ${name} changed since this run started. Use a new run directory.`);
  }
  writeJson(file, { version: 1, ...saved, ...pins });
}

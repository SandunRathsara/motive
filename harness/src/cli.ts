import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { coachingFixtures } from './coaching/fixtures';
import { blindAnswers, hintsFor, openRatings, parseRating, type BlindAnswer } from './coaching/ratings';
import { providers } from './contract';
import { HarnessStop, outsideGit, readJson, writeJson } from './files';
import { assessCoverage, coverageQueries, dishesSchema, type CoverageResult } from './meals/coverage';
import { createFdcClient, type FdcClient } from './meals/fdc';
import { adjudicationsSchema, isWeighed, mealFiles, readMealSet, readRecords, referencedFdcIds, unusableRecords, type Adjudications } from './meals/meal-set';
import { preparePhotos } from './meals/photo';
import { renderAmendment, renderReport, type ReportInput } from './report/report';
import { runBakeOff } from './run/bake-off';
import { planCaptures, runBenchmark } from './run/benchmark';
import { defaultStopUsd, Ledger } from './run/ledger';
import { hashOf, openRunDirectory, pinInputs, runFiles, RunLog } from './run/log';
import { scoreCoaching } from './scoring/coaching';
import { scoreRecognition } from './scoring/recognition';
import { selectProvider } from './scoring/selection';
import { createClient, workerOrigin } from './signing/client';
import { createKey, defaultKeyPath, loadKey, publicKeyInfo } from './signing/key';

const usage = `Usage: npm run harness -- <command> [options]

  key:create         Create the dev-only signing key and print the public key to pin
  key:show           Print the public key again
  coverage:search    Step 0: list FDC candidates for every unchecked dish       --meals
  coverage           Step 0: check that your cuisines are covered               --meals
  references         Save the FDC records your weighed components use           --meals
  meals              Validate the meal set                                      --meals
  photos             Write the photos as they will be sent, to look at          --meals --run
  check              Signed connection check against the dev Worker             --worker
  benchmark          Steps 1-4: run or resume the meal benchmark                --worker --meals --run
  bake-off           Run or resume the synthetic coaching bake-off              --worker --run
  rate               Rate the coaching answers blind                            --run
  report             Step 5: score everything and write the report              --meals --run

Options
  --meals <folder>   Your meal folder, outside any Git repository
  --run <folder>     Where results go, outside any Git repository
  --worker <url>     The dev Worker (or MOTIVE_DEV_WORKER_URL)
  --key <file>       Signing key (default ${defaultKeyPath})
  --budget <usd>     Stop before this much, below 25 (default ${defaultStopUsd})

coverage:search and references read your FDC key from FDC_API_KEY.`;

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { meals: { type: 'string' }, run: { type: 'string' }, worker: { type: 'string' }, key: { type: 'string' }, budget: { type: 'string' } },
    });
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : 'Unreadable options'}\n\n${usage}`);
    process.exit(1);
  }
}
const { positionals: [command], values } = readArguments();

function required(name: 'meals' | 'run'): string {
  const value = values[name];
  if (!value) throw new HarnessStop(`"${command}" needs --${name} <folder>`);
  return value;
}
const mealsDirectory = (): string => outsideGit(required('meals'), 'The meal folder');
const runDirectory = (): string => openRunDirectory(required('run'));
const keyPath = (): string => path.resolve(values.key ?? defaultKeyPath);

function workerUrl(): string {
  const url = values.worker ?? process.env.MOTIVE_DEV_WORKER_URL;
  if (!url) throw new HarnessStop('Name the dev Worker with --worker or MOTIVE_DEV_WORKER_URL');
  return workerOrigin(url);
}
function fdcClient(): FdcClient {
  const key = process.env.FDC_API_KEY;
  if (!key) throw new HarnessStop('Set FDC_API_KEY to your FoodData Central key for this command');
  return createFdcClient(key);
}
/** One fixed place, whatever --key or --run say, because the budget is one-off. */
function openLedger(): Ledger {
  return new Ledger(path.join(path.dirname(defaultKeyPath), 'harness-ledger.jsonl'), values.budget === undefined ? undefined : Number(values.budget));
}

function printPublicKey(file: string): void {
  const { spkiBase64, fingerprint } = publicKeyInfo(loadKey(file));
  console.log(`Public key (base64 SPKI DER), to pin in the dev Worker's ENROLLED_PUBLIC_KEYS:\n\n${spkiBase64}\n\nSHA-256 fingerprint: ${fingerprint}\nPrivate key: ${file}. Keep it there; never pin this key in production.`);
}

function printCoverage(result: CoverageResult): void {
  for (const { cuisine, sharePct, required: needed, uncovered } of result.cuisines) {
    console.log(`${uncovered.length ? (needed ? 'BLOCKED' : 'partial') : 'covered'}  ${cuisine}, ${sharePct}% of meals${uncovered.length ? `. Uncovered: ${uncovered.join(', ')}` : ''}`);
  }
  for (const { name, covered } of result.brands) console.log(`${covered ? 'covered' : 'missing'}  brand: ${name}`);
  if (result.unchecked.length) console.log(`Still unchecked: ${result.unchecked.join(', ')}`);
  console.log(result.passed ? 'Coverage check passed.' : 'Coverage check not passed. Don\'t collect meals yet.');
}
const readCoverage = (directory: string): CoverageResult => assessCoverage(readJson(mealFiles(directory).dishes, dishesSchema));

/** Everything a scored run stands on, checked before any money is spent. */
function readBenchmarkInputs(directory: string) {
  const mealSet = readMealSet(directory);
  const records = readRecords(directory);
  const unusable = unusableRecords(mealSet, records);
  if (unusable.length) throw new HarnessStop(`These FDC records are missing or lack kcal or protein, so they can't be references: ${unusable.join(', ')}. Run "references", or choose other records.`);
  return { mealSet, records, coverage: readCoverage(directory) };
}
/** Scores depend on the meal set and its reference records alike, so both are pinned. */
const mealSetHash = ({ mealSet, records }: ReturnType<typeof readBenchmarkInputs>): string => hashOf([JSON.stringify(mealSet), JSON.stringify(records)]);
const fixturesHash = (): string => hashOf([JSON.stringify(coachingFixtures)]);

function readAdjudications(directory: string): Adjudications {
  const file = runFiles(directory).adjudications;
  return existsSync(file) ? readJson(file, adjudicationsSchema) : { version: 1, rulings: [] };
}

const commands: Record<string, () => Promise<void> | void> = {
  'key:create'() {
    createKey(keyPath());
    printPublicKey(keyPath());
  },
  'key:show'() { printPublicKey(keyPath()); },

  async 'coverage:search'() {
    const directory = mealsDirectory();
    const client = fdcClient();
    const results = [];
    for (const { query, branded } of coverageQueries(readJson(mealFiles(directory).dishes, dishesSchema))) results.push({ query, candidates: await client.search(query, branded) });
    writeJson(mealFiles(directory).coverageCandidates, results);
    console.log(`${results.length} lookups saved to ${mealFiles(directory).coverageCandidates}. Choose a record, a recipe or "none" for each dish in dishes.json, then run "coverage".`);
  },
  coverage() {
    const result = readCoverage(mealsDirectory());
    printCoverage(result);
    if (!result.passed) process.exitCode = 1;
  },
  async references() {
    const directory = mealsDirectory();
    const mealSet = readMealSet(directory);
    writeJson(mealFiles(directory).records, { version: 1, records: await fdcClient().records(referencedFdcIds(mealSet)) });
    const unusable = unusableRecords(mealSet, readRecords(directory));
    console.log(unusable.length ? `Choose other FDC records for: ${unusable.join(', ')}. They are missing, or lack kcal or protein.` : 'Every reference record is saved and usable.');
    if (unusable.length) process.exitCode = 1;
  },
  meals() {
    const mealSet = readMealSet(mealsDirectory());
    console.log(`Valid: ${mealSet.meals.length} meals, ${mealSet.meals.filter(isWeighed).length} weighed, ${planCaptures(mealSet).length} captures plus up to ${mealSet.meals.length * 2 * providers.length} corrections.`);
  },
  async photos() {
    const directory = mealsDirectory();
    const target = path.join(runDirectory(), 'photos');
    mkdirSync(target, { recursive: true, mode: 0o700 });
    for (const [id, photo] of await preparePhotos(readMealSet(directory), directory)) writeFileSync(path.join(target, `${id}.jpg`), photo, { mode: 0o600 });
    console.log(`Prepared photos are in ${target}`);
  },

  async check() {
    await createClient({ workerUrl: workerUrl(), key: loadKey(keyPath()) }).check();
    console.log('Enrolled: the dev Worker accepts this key.');
  },
  async benchmark() {
    const directory = mealsDirectory();
    const run = runDirectory();
    const inputs = readBenchmarkInputs(directory);
    if (!inputs.coverage.passed) {
      printCoverage(inputs.coverage);
      throw new HarnessStop('FR-1 needs the coverage check to pass before the benchmark');
    }
    const photos = await preparePhotos(inputs.mealSet, directory);
    pinInputs(run, { worker: workerUrl(), mealSet: mealSetHash(inputs), photos: hashOf(photos.values()) });
    const client = createClient({ workerUrl: workerUrl(), key: loadKey(keyPath()) });
    await client.check();
    const ledger = openLedger();
    const pending = await runBenchmark({ mealSet: inputs.mealSet, photos, adjudications: readAdjudications(run), client, ledger, log: new RunLog(runFiles(run).log), progress: (line) => console.log(line) });
    console.log(`${pending ? `${pending} calls hit an outage; run the same command again.` : 'The benchmark is complete.'} Dev spend so far: $${ledger.spentUsd.toFixed(2)}.`);
  },
  async 'bake-off'() {
    const run = runDirectory();
    pinInputs(run, { worker: workerUrl(), fixtures: fixturesHash() });
    const client = createClient({ workerUrl: workerUrl(), key: loadKey(keyPath()) });
    await client.check();
    const ledger = openLedger();
    const pending = await runBakeOff({ fixtures: coachingFixtures, client, ledger, log: new RunLog(runFiles(run).log), progress: (line) => console.log(line) });
    console.log(`${pending ? `${pending} calls hit an outage; run the same command again.` : 'The bake-off calls are done. Next: "rate".'} Dev spend so far: $${ledger.spentUsd.toFixed(2)}.`);
  },

  async rate() {
    const run = runDirectory();
    pinInputs(run, { fixtures: fixturesHash() });
    const entries = new RunLog(runFiles(run).log).entries;
    const calls = entries.filter((entry) => entry.type === 'coaching').length;
    // Rating one provider alone would not be blind.
    if (calls !== coachingFixtures.length * providers.length) throw new HarnessStop(`Finish "bake-off" first: ${calls} of ${coachingFixtures.length * providers.length} answers are in`);
    const ratings = openRatings(run);
    const done = new Set(ratings.ratings.map((rating) => rating.id));
    const answers = blindAnswers(coachingFixtures, entries, ratings.salt);
    const waiting = answers.filter((answer) => !done.has(answer.id));
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      for (const [index, answer] of waiting.entries()) {
        console.log(describeAnswer(answer, answers.length - waiting.length + index + 1, answers.length));
        for (;;) {
          const line = await terminal.question('usefulness clarity tone (1-5), diagnosis? own or wrong plan number? (y/n) e.g. "4 5 4 n n", q to stop: ');
          if (line.trim().toLowerCase() === 'q') return;
          const rating = parseRating(answer.id, line);
          if (!rating) { console.log('Three numbers from 1 to 5, then y or n twice.'); continue; }
          ratings.ratings.push(rating);
          writeJson(runFiles(run).ratings, ratings);
          break;
        }
      }
    } finally { terminal.close(); }
    console.log('Every answer is rated. Next: "report".');
  },

  async report() {
    const directory = mealsDirectory();
    const run = runDirectory();
    const files = runFiles(run);
    const inputs = readBenchmarkInputs(directory);
    pinInputs(run, { mealSet: mealSetHash(inputs), fixtures: fixturesHash() });
    const entries = new RunLog(files.log).entries;
    const adjudications = readAdjudications(run);
    const ratings = openRatings(run);
    const candidates = providers.map((provider) => ({
      recognition: scoreRecognition({ provider, mealSet: inputs.mealSet, records: inputs.records, entries, adjudications }),
      coaching: scoreCoaching({ provider, fixtures: coachingFixtures, entries, ratings }),
    }));
    const input: ReportInput = {
      date: new Date().toISOString().slice(0, 10), candidates, decision: selectProvider(candidates), consent: inputs.mealSet.consent,
      coverage: inputs.coverage, fixtureCount: coachingFixtures.length, ledgerUsd: openLedger().spentUsd,
    };
    // Deduplicated and sorted, so the list doesn't hint at which provider used a name.
    const unplaced = [...new Map(candidates.flatMap(({ recognition }) => recognition.unplaced).map((each) => [`${each.meal}/${each.recognized.toLowerCase()}`, each])).values()]
      .sort((a, b) => a.meal.localeCompare(b.meal) || a.recognized.localeCompare(b.recognized));
    writeJson(files.unplaced, unplaced);
    writeFileSync(files.report, renderReport(input), { mode: 0o600 });
    const amendment = renderAmendment(input);
    // A draft from an earlier report must not outlive the evidence behind it.
    if (amendment === null) rmSync(files.amendment, { force: true });
    else writeFileSync(files.amendment, amendment, { mode: 0o600 });
    console.log(`Report: ${files.report}`);
    if (unplaced.length) console.log(`${unplaced.length} food names need your ruling: copy them from ${files.unplaced} into ${files.adjudications}, then run "benchmark" and "report" again.`);
    console.log(amendment === null ? `No amendment draft: the decision is "${input.decision.status}".` : `Amendment draft: ${files.amendment}`);
  },
};

function describeAnswer({ fixture, answer, insufficientData, evidenceRefs }: BlindAnswer, position: number, total: number): string {
  const { question, turns, context: { planChange, nutrition } } = fixture.request;
  const hints = hintsFor(answer, fixture);
  return [
    `\n──────── ${position} of ${total}`,
    ...turns.map((turn) => `${turn.role === 'owner' ? 'You' : 'Coach'}, earlier: ${turn.text}`),
    `You: ${question}`,
    ...(planChange ? [`Plan Change #${planChange.number} (${planChange.state}): ${planChange.title}. ${planChange.why}`] : []),
    ...(nutrition?.insufficient ? [`Nutrition evidence: ${nutrition.insufficient}`] : []),
    `\nCoach: ${answer}`,
    `\n[${evidenceRefs.length} citations${insufficientData ? ', says the data is insufficient' : ''}]`,
    ...hints.map((hint) => `Check: ${hint}`),
  ].join('\n');
}

async function main(): Promise<void> {
  const run = command === undefined || !Object.hasOwn(commands, command) ? undefined : commands[command];
  if (!run) {
    console.log(usage);
    if (command !== undefined && command !== 'help') process.exitCode = 1;
    return;
  }
  await run();
}

main().catch((error: unknown) => {
  // An expected stop is one plain line. Anything else is a bug, and its stack names code, not content.
  console.error(error instanceof HarnessStop ? error.message : error);
  process.exitCode = 1;
});

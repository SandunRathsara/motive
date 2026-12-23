import type { HealthSample, SignalValue, Coverage, HealthReadError, HealthSignalType } from '../health.types';
import { coachingHealthAggregates, dailyWeights, evidenceHealthAggregates, healthDayKey, latestKnownTrendWeight, trendWeight, type SignalDayRange, type SignalRulesContext } from '../health.utils';
import type { SqlConnection } from '@/lib/persistence';
import { createHealthRepository } from './health-repository';

export const healthReadFailure = (): HealthReadError => Object.assign(new Error("Couldn't read cached Health Signals. Try again."), { kind: 'readFailed' as const });

export async function readHealthSamples(type?: HealthSignalType, range?: HealthWorkoutRange) {
  try { return (await createHealthRepository().listSamples(type, range)).rows; }
  catch { throw healthReadFailure(); }
}

/** Local read-only contracts: all derivation stays in the shared SIG rules. */
export async function getDailyWeights(range: SignalDayRange, context: SignalRulesContext = { now: Date.now() }) {
  const rows = await readHealthSamples('bodyMass');
  return dailyWeights(rows, range, context);
}

export async function getTrendWeight(day: string, context: SignalRulesContext = { now: Date.now() }) {
  const rows = await readHealthSamples('bodyMass');
  return trendWeight(rows, day, context);
}

export async function getLatestKnownTrendWeight(context: SignalRulesContext = { now: Date.now() }) {
  return latestKnownTrendWeight(await readHealthSamples('bodyMass'), context);
}

/**
 * Cached weigh-ins that can't be read but could change a day's weight (SIG-5, DATA-6): the days they fall on, and how
 * many have no date that can be trusted. One taken after a readable weigh-in of the same day changes nothing.
 */
export async function getUnreadableWeighIns(context: SignalRulesContext = { now: Date.now() }): Promise<{ days: ReadonlySet<string>; undated: number }> {
  const samples = await readHealthSamples('bodyMass');
  let times;
  try { times = await createHealthRepository().listUnreadableSampleTimes('bodyMass'); }
  catch { throw healthReadFailure(); }
  const days = new Set<string>();
  let undated = 0;
  const trusted = (time: unknown): time is number => Number.isInteger(time) && (time as number) >= 0 && (time as number) <= context.now;
  for (const { startMs, endMs } of times) {
    if (!trusted(startMs) || !trusted(endMs) || healthDayKey(startMs, context) !== healthDayKey(endMs, context)) { undated++; continue; }
    const day = healthDayKey(startMs, context);
    if (!samples.some((sample) => sample.startMs <= startMs && healthDayKey(sample.startMs, context) === day)) days.add(day);
  }
  return { days, undated };
}

export type HealthWorkout = HealthSample & { type: 'workout' };
export type HealthWorkoutRange = { from: number; to: number };

export async function getHealthWorkouts(range: HealthWorkoutRange, context: SignalRulesContext = { now: Date.now() }): Promise<SignalValue<HealthWorkout[]> & { coverage: Coverage }> {
  const rows = await readHealthSamples('workout', range);
  const workouts = rows.filter((sample): sample is HealthWorkout => sample.type === 'workout' && sample.startMs <= context.now);
  const fromDay = healthDayKey(range.from, context), toDay = healthDayKey(range.to, context);
  const coverage: Coverage = { known: new Set(workouts.map((sample) => {
    const day = healthDayKey(sample.startMs, context);
    return day < fromDay ? fromDay : day;
  })).size, of: Math.round((Date.parse(toDay) - Date.parse(fromDay)) / 86_400_000) + 1, unit: 'days' };
  return workouts.length ? { known: true, value: workouts, coverage, provenance: workouts.map((sample) => ({
    sampleId: sample.id, sampleTime: sample.startMs, source: sample.source, userEntered: sample.userEntered,
  })) } : { known: false, reason: 'noSamples', coverage };
}

export async function getHealthCoachingContext(context: SignalRulesContext = { now: Date.now() }) {
  const rows = await readHealthSamples();
  return coachingHealthAggregates(rows, context);
}

/** Pass the transaction connection when building an Evidence Snapshot: the shared handle queues behind that transaction. */
export async function getHealthEvidenceContext(context: SignalRulesContext = { now: Date.now() }, connection?: SqlConnection) {
  try { return evidenceHealthAggregates((await createHealthRepository(connection).listSamples()).rows, context); }
  catch { throw healthReadFailure(); }
}

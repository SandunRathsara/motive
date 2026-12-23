import type { MetricRow } from '@/features/metrics';
import { dayKey, type OffsetAt } from '@/lib/utils/time';

type ReportMetric = Pick<MetricRow, 'build' | 'duration_ms' | 'recorded_at'> & { event_type: string };

export interface GateReportGroup {
  eventType: string;
  count: number;
  medianMs: number | null;
  p90Ms: number | null;
  p95Ms?: number | null;
}
export interface GateReportBuild { build: string; count: number }
export interface GateReportDayTotal { day: string; totalMs: number; count: number }
export interface GateReportSummary {
  groups: GateReportGroup[];
  builds: GateReportBuild[];
  uncleanExitCount: number;
  dailyTotals: GateReportDayTotal[];
}
export interface GateReportOptions {
  eventTypes: readonly string[];
  build?: string;
  offsetAt?: OffsetAt;
}

export interface FoodCaptureSummary {
  captureType: 'photo' | 'sentence';
  /** Captures finished in one go. Resumed ones are counted apart and stay out of the medians (§10b). */
  count: number;
  medianMs: number | null;
  p90Ms: number | null;
  medianCorrections: '0' | '1' | '2+' | null;
  resumedCount: number;
}

/** Nearest rank over ascending samples; below five samples a statistic says nothing. */
const nearestRank = <T>(sorted: readonly T[], percent: number): T | null =>
  sorted.length < 5 ? null : sorted[Math.ceil(percent / 100 * sorted.length) - 1];
const durationsOf = (rows: readonly ReportMetric[]) => rows.flatMap((row) => row.duration_ms === null ? [] : [row.duration_ms]).sort((a, b) => a - b);
const isInputTime = (eventType: string) => eventType === 'food_active_input' || eventType === 'set_logging' || /^food_(photo|sentence)_/.test(eventType);

/** Rows have already been validated by their owning repository. */
export function summarizeGateMetrics(rows: readonly ReportMetric[], { eventTypes, build, offsetAt }: GateReportOptions): GateReportSummary {
  const byEvent = new Map<string, ReportMetric[]>();
  const buildCounts = new Map<string, number>();
  const dailyTotals = new Map<string, GateReportDayTotal>();
  for (const row of rows) {
    buildCounts.set(row.build, (buildCounts.get(row.build) ?? 0) + 1);
    if (build !== undefined && row.build !== build) continue;
    const samples = byEvent.get(row.event_type) ?? [];
    samples.push(row);
    byEvent.set(row.event_type, samples);
    if (row.duration_ms !== null && isInputTime(row.event_type)) {
      const day = dayKey(row.recorded_at, offsetAt);
      const total = dailyTotals.get(day) ?? { day, totalMs: 0, count: 0 };
      total.totalMs += row.duration_ms;
      total.count += 1;
      dailyTotals.set(day, total);
    }
  }
  const knownTypes = new Set(eventTypes);
  const types = [...knownTypes, ...[...byEvent.keys()].filter((type) => !knownTypes.has(type)).sort()];
  return {
    groups: types.map((eventType) => {
      const samples = byEvent.get(eventType) ?? [];
      const durations = eventType === 'unclean_exit' ? [] : durationsOf(samples);
      const percentile = (p: number) => nearestRank(durations, p);
      return {
        eventType, count: samples.length, medianMs: percentile(50), p90Ms: percentile(90),
        ...(eventType === 'recognition_wait' ? { p95Ms: percentile(95) } : {}),
      };
    }),
    builds: [...buildCounts].sort(([a], [b]) => a.localeCompare(b)).map(([build, count]) => ({ build, count })),
    uncleanExitCount: byEvent.get('unclean_exit')?.length ?? 0,
    dailyTotals: [...dailyTotals.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

const correctionTypes = [['0', '0_corrections'], ['1', '1_correction'], ['2+', '2_plus_corrections']] as const;

/** UX-3 and UX-4: photo and sentence meals apart, each with its input time and correction count. */
export function summarizeFoodCaptures(rows: readonly ReportMetric[], { build }: Pick<GateReportOptions, 'build'> = {}): FoodCaptureSummary[] {
  const selected = build === undefined ? rows : rows.filter((row) => row.build === build);
  return (['photo', 'sentence'] as const).map((captureType) => {
    const ofType = (suffix: string) => selected.filter((row) => row.event_type === `food_${captureType}_${suffix}`);
    // Fewest corrections first, so the labels are already in rank order.
    const captures = correctionTypes.flatMap(([corrections, suffix]) => ofType(suffix).map((row) => ({ corrections, row })));
    const durations = durationsOf(captures.map(({ row }) => row));
    return {
      captureType, count: captures.length, medianMs: nearestRank(durations, 50), p90Ms: nearestRank(durations, 90),
      medianCorrections: nearestRank(captures.map(({ corrections }) => corrections), 50),
      resumedCount: ofType('resumed').length,
    };
  });
}

import { judgeGates, summarizeFoodCaptures, summarizeGateMetrics } from './report.utils';

const eventTypes = ['food_active_input', 'recognition_wait', 'set_logging', 'unclean_exit'];
const sample = (event_type: string, duration_ms: number | null, extra: { build?: string; recorded_at?: number } = {}) => ({
  event_type, duration_ms, build: '1.0.0+1', recorded_at: Date.UTC(2026, 10, 8, 12), ...extra,
});

test('empty reports retain the known vocabulary in display order with unknown durations', () => {
  expect(summarizeGateMetrics([], { eventTypes })).toEqual({
    groups: [
      { eventType: 'food_active_input', count: 0, medianMs: null, p90Ms: null },
      { eventType: 'recognition_wait', count: 0, medianMs: null, p90Ms: null, p95Ms: null },
      { eventType: 'set_logging', count: 0, medianMs: null, p90Ms: null },
      { eventType: 'unclean_exit', count: 0, medianMs: null, p90Ms: null },
    ],
    builds: [], uncleanExitCount: 0, dailyTotals: [],
  });
});

test('uses nearest-rank percentiles, including the lower middle sample and recognition-wait p95', () => {
  const rows = [
    ...[2000, 100, 1900, 200, 1800, 300, 1700, 400, 1600, 500, 1500, 600, 1400, 700, 1300, 800, 1200, 900, 1100, 1000]
      .map((duration) => sample('recognition_wait', duration)),
    ...[11, 500, 1, 71, 5, 12].map((duration) => sample('set_logging', duration)),
  ];
  const { groups } = summarizeGateMetrics(rows, { eventTypes });
  expect(groups[1]).toEqual({ eventType: 'recognition_wait', count: 20, medianMs: 1000, p90Ms: 1800, p95Ms: 1900 });
  expect(groups[2]).toEqual({ eventType: 'set_logging', count: 6, medianMs: 11, p90Ms: 500 });
  expect(rows[0].duration_ms).toBe(2000);
});

test.each([
  { durations: [400], count: 1, medianMs: null, p90Ms: null, p95Ms: null },
  { durations: [400, 300, 200, 100], count: 4, medianMs: null, p90Ms: null, p95Ms: null },
  { durations: [400, 300, 200, 100, 0], count: 5, medianMs: 200, p90Ms: 400, p95Ms: 400 },
])('keeps the count but suppresses statistics below five samples: $durations', ({ durations, count, medianMs, p90Ms, p95Ms }) => {
  const { groups } = summarizeGateMetrics(durations.map((duration) => sample('recognition_wait', duration)), { eventTypes });
  expect(groups[1]).toEqual({ eventType: 'recognition_wait', count, medianMs, p90Ms, p95Ms });
});

test('accepts arbitrary vocabulary, appends unknown types alphabetically, and exposes crash evidence without durations', () => {
  const rows = [
    sample('z_future', 500),
    ...[null, null, null, null, null].map((duration) => sample('unclean_exit', duration)),
    ...[0, 0, 0, 0, 0].map((duration) => sample('a_future', duration)),
  ];
  const report = summarizeGateMetrics(rows, { eventTypes: ['custom_z', 'recognition_wait', 'unclean_exit'] });
  expect(report.groups).toEqual([
    { eventType: 'custom_z', count: 0, medianMs: null, p90Ms: null },
    { eventType: 'recognition_wait', count: 0, medianMs: null, p90Ms: null, p95Ms: null },
    { eventType: 'unclean_exit', count: 5, medianMs: null, p90Ms: null },
    { eventType: 'a_future', count: 5, medianMs: 0, p90Ms: 0 },
    { eventType: 'z_future', count: 1, medianMs: null, p90Ms: null },
  ]);
  expect(report.uncleanExitCount).toBe(5);
});

test('daily input totals combine food and training across the 04:00 local boundary, excluding waits and other events', () => {
  const rows = [
    sample('food_active_input', 0, { recorded_at: Date.UTC(2026, 10, 8, 22, 30) }),
    sample('set_logging', 2000, { recorded_at: Date.UTC(2026, 10, 7, 22, 30) }),
    sample('food_active_input', 1000, { recorded_at: Date.UTC(2026, 10, 7, 22, 29, 59) }),
    sample('recognition_wait', 99000), sample('future_event', 9000), sample('unclean_exit', null),
    sample('food_active_input', 3000),
    sample('food_photo_1_correction', 400), sample('food_sentence_resumed', 600), sample('recognition_timeout', 45000),
    sample('capture_to_confirmed_photo', 6400), sample('set_edit', 0),
  ];
  expect(summarizeGateMetrics(rows, { eventTypes, offsetAt: () => 330 }).dailyTotals).toEqual([
    { day: '2026-11-07', totalMs: 1000, count: 1 },
    { day: '2026-11-08', totalMs: 6000, count: 4 },
    { day: '2026-11-09', totalMs: 0, count: 1 },
  ]);
});

test('build selection filters statistics, daily totals and crash evidence but never the contributing-build counts', () => {
  const rows = [
    sample('food_active_input', 9000, { build: '1.0.0+2' }),
    sample('food_active_input', 8000, { build: '1.0.0+2' }),
    sample('set_logging', 250, { build: '1.0.0+2' }),
    sample('unclean_exit', null, { build: '1.0.0+2' }),
    sample('unclean_exit', null, { build: '1.0.0+2' }),
    ...[100, 200, 300, 400, 500].map((duration) => sample('food_active_input', duration)),
    sample('unclean_exit', null),
  ];
  const all = summarizeGateMetrics(rows, { eventTypes, offsetAt: () => 0 });
  const selected = summarizeGateMetrics(rows, { eventTypes, build: '1.0.0+1', offsetAt: () => 0 });
  const missing = summarizeGateMetrics(rows, { eventTypes, build: 'missing', offsetAt: () => 0 });
  const builds = [{ build: '1.0.0+1', count: 6 }, { build: '1.0.0+2', count: 5 }];
  expect(all.builds).toEqual(builds);
  expect(all.groups[0]).toEqual({ eventType: 'food_active_input', count: 7, medianMs: 400, p90Ms: 9000 });
  expect(all.uncleanExitCount).toBe(3);
  expect(all.dailyTotals).toEqual([{ day: '2026-11-08', totalMs: 18750, count: 8 }]);
  expect(selected.builds).toEqual(builds);
  expect(selected.groups[0]).toEqual({ eventType: 'food_active_input', count: 5, medianMs: 300, p90Ms: 500 });
  expect(selected.groups[2]).toEqual({ eventType: 'set_logging', count: 0, medianMs: null, p90Ms: null });
  expect(selected.uncleanExitCount).toBe(1);
  expect(selected.dailyTotals).toEqual([{ day: '2026-11-08', totalMs: 1500, count: 5 }]);
  expect(missing.builds).toEqual(builds);
  expect(missing.groups.map((group) => group.count)).toEqual([0, 0, 0, 0]);
  expect(missing.uncleanExitCount).toBe(0);
  expect(missing.dailyTotals).toEqual([]);
});

describe('food captures', () => {
  const unknown = { medianMs: null, p90Ms: null, medianCorrections: null };
  test('photo and sentence apart; resumed captures are counted but stay out of the medians', () => {
    const rows = [
      sample('food_photo_2_plus_corrections', 900), sample('food_photo_0_corrections', 500), sample('food_photo_1_correction', 100),
      sample('food_photo_0_corrections', 300), sample('food_photo_1_correction', 700),
      sample('food_photo_resumed', 90_000), sample('food_photo_resumed', 80_000),
      sample('food_sentence_0_corrections', 400), sample('food_active_input', 50), sample('recognition_wait', 5000),
    ];
    expect(summarizeFoodCaptures(rows)).toEqual([
      { captureType: 'photo', count: 5, medianMs: 500, p90Ms: 900, medianCorrections: '1', resumedCount: 2 },
      { captureType: 'sentence', count: 1, ...unknown, resumedCount: 0 },
    ]);
  });

  test.each([
    { types: ['0_corrections', '0_corrections', '0_corrections', '2_plus_corrections', '1_correction'], median: '0' },
    { types: ['2_plus_corrections', '0_corrections', '2_plus_corrections', '2_plus_corrections', '1_correction'], median: '2+' },
    { types: ['0_corrections', '0_corrections', '0_corrections', '0_corrections'], median: null },
    { types: ['0_corrections', '0_corrections', '0_corrections', '0_corrections', 'resumed'], median: null },
  ])('the median correction count of $types is $median', ({ types, median }) => {
    expect(summarizeFoodCaptures(types.map((type) => sample(`food_sentence_${type}`, 100)))[1].medianCorrections).toBe(median);
  });

  test('the build filter applies', () => {
    const rows = [sample('food_photo_0_corrections', 1), sample('food_photo_resumed', 1, { build: '1.0.0+2' })];
    expect(summarizeFoodCaptures(rows, { build: '1.0.0+2' })[0]).toEqual({ captureType: 'photo', count: 0, ...unknown, resumedCount: 1 });
    expect(summarizeFoodCaptures(rows, { build: undefined })[0]).toMatchObject({ count: 1, resumedCount: 1 });
  });
});

test('edits after saving are counted, never timed, and stay out of the set median', () => {
  const rows = [...[3000, 4000, 5000, 6000, 7000].map((duration) => sample('set_logging', duration)), ...Array.from({ length: 6 }, () => sample('set_edit', 0))];
  expect(summarizeGateMetrics(rows, { eventTypes: ['set_logging', 'set_edit'] }).groups).toEqual([
    { eventType: 'set_logging', count: 5, medianMs: 5000, p90Ms: 7000 },
    { eventType: 'set_edit', count: 6, medianMs: null, p90Ms: null },
  ]);
});

describe('pass marks (§10b)', () => {
  const judge = (rows: ReturnType<typeof sample>[]) => judgeGates(summarizeGateMetrics(rows, { eventTypes }).groups, summarizeFoodCaptures(rows));
  const times = (type: string, count: number, duration: number) => Array.from({ length: count }, () => sample(type, duration));

  test('without samples nothing is judged', () => {
    expect(judge([])).toEqual({ photo: 'notEnoughData', sentence: 'notEnoughData', repeatSet: 'notEnoughData', recognitionWait: 'notEnoughData' });
  });

  test.each([
    ['photo', 'food_photo_2_plus_corrections', 15_000], ['sentence', 'food_sentence_1_correction', 10_000], ['repeatSet', 'set_logging', 5_000],
  ] as const)('%s needs 5 samples and a median at or under its limit', (gate, type, limit) => {
    expect(judge(times(type, 4, 1))[gate]).toBe('notEnoughData');
    expect(judge(times(type, 5, limit))[gate]).toBe('met');
    expect(judge(times(type, 5, limit + 1))[gate]).toBe('notMet');
  });

  test('a fast sentence median misses with 2 or more corrections, and resumed drafts never make up the 5 samples', () => {
    expect(judge(times('food_sentence_2_plus_corrections', 5, 1_000)).sentence).toBe('notMet');
    expect(judge([...times('food_sentence_0_corrections', 4, 1_000), ...times('food_sentence_resumed', 3, 1_000)]).sentence).toBe('notEnoughData');
  });

  test('the recognition wait needs 20 samples, and both its median and its p95', () => {
    expect(judge(times('recognition_wait', 19, 1_000)).recognitionWait).toBe('notEnoughData');
    expect(judge([...times('recognition_wait', 19, 8_000), ...times('recognition_wait', 1, 40_000)]).recognitionWait).toBe('met');
    expect(judge([...times('recognition_wait', 18, 8_000), ...times('recognition_wait', 2, 20_001)]).recognitionWait).toBe('notMet');
    expect(judge(times('recognition_wait', 20, 8_001)).recognitionWait).toBe('notMet');
  });
});

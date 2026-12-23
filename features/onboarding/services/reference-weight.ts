import { getLatestKnownTrendWeight } from '@/features/health';

/** NUT-8 reference weight: the latest known Trend Weight (today's when known), or null to use the Profile weight. */
export async function readReferenceTrendWeight(now = Date.now()): Promise<number | null> {
  try {
    const trend = await getLatestKnownTrendWeight({ now });
    return trend.known ? trend.value : null;
  } catch { return null; }
}

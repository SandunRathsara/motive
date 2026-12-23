import type { SqlConnection } from '@/lib/persistence';
import { dailyWeights, healthDayKey, latestKnownTrendWeight, trendWeight, type SignalDayRange, type SignalRulesContext } from '../health.utils';
import { healthReadFailure } from './health-read';
import { createHealthRepository } from './health-repository';

/**
 * SIG-5 day weights and Trend Weight for a caller already inside a record transaction. The other reads in
 * this folder go through the shared record handle, which queues behind that transaction and would never resolve.
 */
export async function getWeightEvidenceIn(tx: SqlConnection, range: SignalDayRange, context: SignalRulesContext) {
  let samples;
  try { samples = (await createHealthRepository(tx).listSamples('bodyMass')).rows; }
  catch { throw healthReadFailure(); }
  return {
    days: dailyWeights(samples, range, context).days,
    trendWeight: trendWeight(samples, healthDayKey(context.now, context), context),
    latestKnownTrendWeight: latestKnownTrendWeight(samples, context),
  };
}

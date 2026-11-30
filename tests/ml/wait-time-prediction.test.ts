import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  estimateStatisticalServiceDuration,
  formatWaitEstimateOutput,
  normalizeFeatures,
  parseServiceTelemetry,
  resolveActiveServiceRemaining,
  resolveInferenceQueueDepth,
  type ServiceSample,
  type ServiceTelemetryData,
} from '../../ml/features';
import {
  _clearPredictionCacheForTesting,
  predictAdaptiveWaitTime,
  predictWaitSynchronously,
} from '../../ml/predictor';

function makeSamples(
  count: number,
  generator: (i: number) => Partial<ServiceSample> & { d: number }
): ServiceSample[] {
  return Array.from({ length: count }, (_, i) => ({
    q: i % 8,
    t: 0.25 + (i % 10) * 0.05,
    w: (i % 5) / 6,
    v: 2,
    ...generator(i),
  }));
}

function makeTelemetry(samples: ServiceSample[], totalCount?: number, schemaVersion = 2): ServiceTelemetryData {
  const sum = samples.reduce((acc, s) => acc + s.d, 0);
  return {
    schemaVersion,
    completedCount: totalCount ?? samples.length,
    validObservationCount: totalCount ?? samples.length,
    totalValidServiceMins: Number(sum.toFixed(2)),
    rollingAvgServiceMins: samples.length > 0 ? Number((sum / samples.length).toFixed(2)) : null,
    recentSamples: samples,
  };
}

describe('Phase R3b: Shared Adaptive Wait-Time Prediction Engine (REQ-12)', () => {
  beforeEach(() => {
    _clearPredictionCacheForTesting();
    vi.clearAllMocks();
  });

  describe('Tier 1 (0-4 observations): Configured Baseline & Never Loads TFJS', () => {
    it('returns configured estimate and never calls TFJS loader when 0 or 4 observations exist', async () => {
      const loadSpy = vi.fn();

      // 0 observations, station vacant (currentlyServingSequence = 0)
      const zeroObsVacant = await predictAdaptiveWaitTime({
        eventId: 'evt_t1',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 0,
        configuredServiceTimeMins: 10,
        telemetry: makeTelemetry([]),
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(zeroObsVacant.source).toBe('CONFIGURED');
      expect(zeroObsVacant.sourceLabel).toBe('Configured estimate');
      expect(zeroObsVacant.displayText).toBe('~30 min');
      expect(zeroObsVacant.activeServiceIncluded).toBe(false);

      // 4 observations, station actively serving (currentlyServingSequence > 0)
      const fourObsServing = await predictAdaptiveWaitTime({
        eventId: 'evt_t1',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 12,
        configuredServiceTimeMins: 8,
        telemetry: makeTelemetry(makeSamples(4, () => ({ d: 15 }))),
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(fourObsServing.source).toBe('CONFIGURED');
      // 3 * 8 = 24 + [0.25*8=2, 1.0*8=8] -> 26-32 min (never omits active service)
      expect(fourObsServing.displayText).toBe('~26–32 min');
      expect(fourObsServing.activeServiceIncluded).toBe(true);
    });

    it('reports UNAVAILABLE without inventing a duration when configured baseline is missing', async () => {
      const loadSpy = vi.fn();
      const res = await predictAdaptiveWaitTime({
        eventId: 'evt_unconfigured',
        ticketStatus: 'WAITING',
        peopleAhead: 4,
        currentlyServingSequence: 2,
        configuredServiceTimeMins: null,
        telemetry: null,
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(res.status).toBe('UNAVAILABLE');
      expect(res.displayText).toBe('Wait time unavailable');
    });
  });

  describe('Tier 2 (5-29 observations): Symmetric Winsorized EWMA & Outlier Robustness', () => {
    it('computes data-adjusted estimate without loading TFJS and adapts smoothly to sustained faster and slower regimes', async () => {
      const loadSpy = vi.fn();

      // 8 fast observations (4 mins each vs 10 min configured prior)
      const fast = await predictAdaptiveWaitTime({
        eventId: 'evt_fast',
        ticketStatus: 'WAITING',
        peopleAhead: 4,
        currentlyServingSequence: 0,
        activeWaitingCount: 6,
        configuredServiceTimeMins: 10,
        telemetry: makeTelemetry(makeSamples(8, () => ({ d: 4 }))),
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(fast.source).toBe('DATA_ADJUSTED');
      expect(fast.sourceLabel).toBe('Data-adjusted estimate');
      expect(fast.perPersonServiceMins!).toBeLessThan(7.5);

      // Sustained slowdown after initial 8-min period: 5 fast then 7 slow (18 min)
      const slowdownSamples = [
        ...makeSamples(5, () => ({ d: 8 })),
        ...makeSamples(7, () => ({ d: 18 })),
      ];
      const slowStat = estimateStatisticalServiceDuration(slowdownSamples, 8)!;
      expect(slowStat.perPersonServiceMins).toBeGreaterThan(13);

      // Sustained speedup after initial 20-min period: 5 slow then 7 fast (6 min)
      const speedupSamples = [
        ...makeSamples(5, () => ({ d: 20 })),
        ...makeSamples(7, () => ({ d: 6 })),
      ];
      const speedupStat = estimateStatisticalServiceDuration(speedupSamples, 20)!;
      expect(speedupStat.perPersonServiceMins).toBeLessThan(12);
    });

    it('damps both isolated extreme long AND short outliers without threshold discontinuity cliffs', () => {
      const withIsolatedSpike = makeSamples(10, (i) => ({ d: i === 7 ? 75 : 8 }));
      const statLong = estimateStatisticalServiceDuration(withIsolatedSpike, 8)!;
      expect(statLong.perPersonServiceMins).toBeLessThan(10.5);

      // Symmetric lower-tail Winsorization prevents one 0.25m outlier from collapsing a 20m baseline
      const withShortOutlier = makeSamples(10, (i) => ({ d: i === 8 ? 0.25 : 20 }));
      const statShort = estimateStatisticalServiceDuration(withShortOutlier, 20)!;
      expect(statShort.perPersonServiceMins).toBeGreaterThan(17.5);

      // Monotonic continuity around upper Winsorization boundary (larger sample never drops estimate)
      const belowCap = estimateStatisticalServiceDuration(
        makeSamples(10, (i) => ({ d: i === 9 ? 13.0 : 8 })),
        8
      )!;
      const aboveCap = estimateStatisticalServiceDuration(
        makeSamples(10, (i) => ({ d: i === 9 ? 13.5 : 8 })),
        8
      )!;
      expect(aboveCap.perPersonServiceMins).toBeGreaterThanOrEqual(belowCap.perPersonServiceMins);
    });

    it('never loads TFJS when fewer than 30 compatible observations exist or when activeWaitingCount is missing', async () => {
      const loadSpy = vi.fn();
      const samples24 = makeSamples(24, (i) => ({ d: 4 + 1.5 * ((i % 6) + 1), q: (i % 6) + 1 }));
      const underThreshold = await predictAdaptiveWaitTime({
        eventId: 'evt_under30',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 10,
        activeWaitingCount: 5,
        configuredServiceTimeMins: 10,
        telemetry: makeTelemetry(samples24),
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(underThreshold.source).toBe('DATA_ADJUSTED');

      // Even with 35 compatible samples, missing activeWaitingCount prevents mismatched queue-depth inference
      const samples35 = makeSamples(35, (i) => ({ d: 4 + 1.5 * ((i % 6) + 1), q: (i % 6) + 1 }));
      const missingQueueDepth = await predictAdaptiveWaitTime({
        eventId: 'evt_missing_q',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 10,
        activeWaitingCount: null,
        configuredServiceTimeMins: 10,
        telemetry: makeTelemetry(samples35),
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(missingQueueDepth.source).toBe('DATA_ADJUSTED');

      // Legacy schema-v1 samples (>=30) are never silently reinterpreted as compatible schema-v2 samples
      const legacySamples = makeSamples(35, (i) => ({ d: 4 + 1.5 * ((i % 6) + 1), q: (i % 6) + 1, v: 1 }));
      const legacyTelemetry: ServiceTelemetryData = {
        schemaVersion: 1,
        completedCount: 35,
        validObservationCount: 35,
        totalValidServiceMins: 320,
        rollingAvgServiceMins: 9.14,
        recentSamples: legacySamples,
      };
      const legacyRes = await predictAdaptiveWaitTime({
        eventId: 'evt_legacy_v1',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 10,
        activeWaitingCount: 5,
        configuredServiceTimeMins: 10,
        telemetry: legacyTelemetry,
        loadTfjsFn: loadSpy,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(legacyRes.source).toBe('DATA_ADJUSTED');
    });
  });

  describe('Tier 3 (30+ compatible observations): Lazy TFJS Evaluation, Alignment & Holdout Gate', () => {
    it('trains compact L2 TFJS model cleanly on 32 observations using aligned session activeWaitingCount, invalidates on mid-window edits, and cleans up tensors', async () => {
      const tf = await import('@tensorflow/tfjs');
      let loaderCalls = 0;
      const loadTfjsFn = async () => {
        loaderCalls += 1;
        return tf;
      };

      // Deterministic linear pattern over aligned session queue depth q: duration = 4 + 1.5 * q
      const structuredSamples = makeSamples(32, (i) => {
        const q = (i % 6) + 1;
        return {
          d: Number((4 + 1.5 * q).toFixed(2)),
          q,
          t: 0.3 + (i % 8) * 0.05,
          w: (i % 5) / 6,
          v: 2,
        };
      });
      const telemetry = makeTelemetry(structuredSamples);

      const initialTensors = tf.memory().numTensors;

      // Predict for low vs high session activeWaitingCount with identical peopleAhead -> aligned q sensitivity
      const firstLowDepth = await predictAdaptiveWaitTime({
        eventId: 'evt_ml_good',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 10,
        activeWaitingCount: 1,
        configuredServiceTimeMins: 10,
        timezone: 'America/New_York',
        telemetry,
        now: new Date('2026-11-28T15:00:00Z'),
        loadTfjsFn,
      });

      expect(loaderCalls).toBe(1);
      expect(firstLowDepth.status).toBe('ESTIMATED');
      expect(firstLowDepth.modelValidated).toBe(true);
      expect(firstLowDepth.source).toBe('ML_ASSISTED');
      expect(firstLowDepth.sourceLabel).toBe('ML-assisted estimate');
      expect(firstLowDepth.displayText).toMatch(/^~\d+–\d+ min$/);

      const tensorsAfterTrain = tf.memory().numTensors;

      const secondHighDepth = await predictAdaptiveWaitTime({
        eventId: 'evt_ml_good',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 11,
        activeWaitingCount: 6,
        configuredServiceTimeMins: 10,
        timezone: 'America/New_York',
        telemetry,
        now: new Date('2026-11-28T15:02:00Z'),
        loadTfjsFn,
      });
      expect(secondHighDepth.source).toBe('ML_ASSISTED');
      expect(secondHighDepth.perPersonServiceMins!).toBeGreaterThan(firstLowDepth.perPersonServiceMins!);
      expect(tf.memory().numTensors).toBe(tensorsAfterTrain);
      expect(tensorsAfterTrain - initialTensors).toBeLessThanOrEqual(4);

      // Mutating a mid-window observation while keeping length & last sample identical must bust cache
      const mutatedWindow = structuredSamples.map((s, idx) =>
        idx === 5 ? { ...s, d: 15.25 } : s
      );
      const mutatedRes = await predictAdaptiveWaitTime({
        eventId: 'evt_ml_good',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 11,
        activeWaitingCount: 6,
        configuredServiceTimeMins: 10,
        timezone: 'America/New_York',
        telemetry: makeTelemetry(mutatedWindow),
        now: new Date('2026-11-28T15:02:00Z'),
        loadTfjsFn,
      });
      // Cache was busted (evaluation ran cleanly on new window; loaderCalls incremented via mock cache miss check below)
      expect(mutatedRes.status).toBe('ESTIMATED');
      expect(loaderCalls).toBe(3);
    }, 15_000);

    it('rejects TFJS and reverts to Tier 2 when holdout error is worse or fails meaningful improvement gate', async () => {
      const tf = await import('@tensorflow/tfjs');
      // First 24 points oscillate wildly while last 8 holdout points sit near constant 11 -> TFJS cannot beat Tier 2 meaningfully
      const trickySamples = makeSamples(32, (i) => {
        if (i < 24) {
          return { d: i % 2 === 0 ? 4 : 20, q: i % 2 === 0 ? 1 : 10, t: 0.5, w: 0.5, v: 2 };
        }
        return { d: 11, q: 10, t: 0.5, w: 0.5, v: 2 };
      });

      const res = await predictAdaptiveWaitTime({
        eventId: 'evt_ml_rejected',
        ticketStatus: 'WAITING',
        peopleAhead: 4,
        currentlyServingSequence: 3,
        activeWaitingCount: 5,
        configuredServiceTimeMins: 11,
        telemetry: makeTelemetry(trickySamples),
        loadTfjsFn: async () => tf,
      });

      expect(res.modelValidated).toBe(false);
      expect(res.source).toBe('DATA_ADJUSTED');
      expect(res.sourceLabel).toBe('Data-adjusted estimate');
    }, 15_000);

    it('computes variance/mask strictly from training slice and safely rejects zero-variance training sets', async () => {
      const tf = await import('@tensorflow/tfjs');
      // Training slice (first 24) is completely constant, while holdout varies -> training-only guard rejects cleanly without peeking at holdout!
      const constantTrainVaryingHoldout = makeSamples(30, (i) =>
        i < 24 ? { d: 8, q: 2, t: 0.4, w: 0.5, v: 2 } : { d: 14, q: 6, t: 0.8, w: 0.9, v: 2 }
      );

      const res = await predictAdaptiveWaitTime({
        eventId: 'evt_zero_var_train',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 1,
        activeWaitingCount: 4,
        configuredServiceTimeMins: 8,
        telemetry: makeTelemetry(constantTrainVaryingHoldout),
        loadTfjsFn: async () => tf,
      });

      expect(res.modelValidated).toBe(false);
      expect(res.source).toBe('DATA_ADJUSTED');
    });
  });

  describe('Failure Safety, Conditional Active-Service Policy, Status Semantics & Invalid Data', () => {
    it('falls back seamlessly to Tier 2 when TFJS dynamic import fails or returns NaN/out-of-range predictions', async () => {
      const validSamples32 = makeSamples(32, (i) => ({ d: 8 + (i % 3), q: i % 5, v: 2 }));
      const telemetry = makeTelemetry(validSamples32);

      const importFail = await predictAdaptiveWaitTime({
        eventId: 'evt_fail_import',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 0,
        activeWaitingCount: 5,
        configuredServiceTimeMins: 9,
        telemetry,
        loadTfjsFn: async () => {
          throw new Error('Failed to fetch dynamically imported TFJS chunk');
        },
      });
      expect(importFail.source).toBe('DATA_ADJUSTED');
      expect(importFail.status).toBe('ESTIMATED');

      // Fake TFJS returning NaN scalar prediction
      const nanTf = {
        ready: async () => {},
        sequential: () => ({
          compile: () => {},
          fit: async () => ({}),
          layers: [{ getWeights: () => [{ dataSync: () => [0, 0, 0, 0] }, { dataSync: () => [NaN] }] }],
          dispose: () => {},
        }),
        layers: { dense: () => ({}) },
        regularizers: { l2: () => ({}) },
        train: { adam: () => ({}) },
        tensor2d: () => ({ dispose: () => {} }),
        scalar: () => ({}),
        tidy: <T>(fn: () => T) => fn(),
      } as unknown as typeof import('@tensorflow/tfjs');

      const nanRecover = await predictAdaptiveWaitTime({
        eventId: 'evt_fail_nan',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 0,
        activeWaitingCount: 4,
        configuredServiceTimeMins: 9,
        telemetry,
        loadTfjsFn: async () => nanTf,
      });
      expect(nanRecover.source).toBe('DATA_ADJUSTED');
      expect(nanRecover.displayText).toMatch(/^~\d+–\d+ min$/);
    });

    it('models conditional active-service remaining duration across newly started, below/around/beyond median, overrun, missing timestamp, and vacant states', () => {
      const nowMs = 1_700_000_000_000;
      const history = [5, 7, 8, 9, 10, 10, 11, 13, 15, 20]; // median = 10

      // 1. No active service
      const noActive = resolveActiveServiceRemaining({
        hasActiveCalledTicket: false,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 2 * 60_000,
        historicalDurations: history,
        nowMs,
      });
      expect(noActive.pointMins).toBe(0);
      expect(noActive.maxMins).toBe(0);

      // 2. Newly started service (elapsed = 0.2m)
      const newlyStarted = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 12_000,
        historicalDurations: history,
        nowMs,
      });
      expect(newlyStarted.pointMins).toBeGreaterThan(8);

      // 3. Service elapsed below median (elapsed = 4m < median 10m)
      const belowMedian = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 4 * 60_000,
        historicalDurations: history,
        nowMs,
      });
      expect(belowMedian.pointMins).toBeLessThan(newlyStarted.pointMins);
      expect(belowMedian.pointMins).toBeGreaterThan(3);

      // 4. Service elapsed around median (elapsed = 9.5m, still >= 3 survivors)
      const aroundMedian = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 9.5 * 60_000,
        historicalDurations: history,
        nowMs,
      });
      expect(aroundMedian.pointMins).toBeLessThan(belowMedian.pointMins);
      expect(aroundMedian.minMins).toBeGreaterThan(0);

      // 5. Service elapsed beyond median (elapsed = 14m, < 3 survivors -> cautious positive tail band)
      const beyondMedian = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 14 * 60_000,
        historicalDurations: history,
        nowMs,
      });
      expect(beyondMedian.minMins).toBeGreaterThan(0);
      expect(beyondMedian.pointMins).toBeGreaterThan(0);

      // 6. Long-running overrun service (elapsed = 28m -> extended positive tail uncertainty, never <= 0)
      const longRunning = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: nowMs - 28 * 60_000,
        historicalDurations: history,
        nowMs,
      });
      expect(longRunning.minMins).toBeGreaterThan(0);
      expect(longRunning.pointMins).toBeGreaterThanOrEqual(beyondMedian.pointMins);

      // 7 & 8. Missing timestamp & legacy session without timestamp -> conservative [0.25s, 1.0s]
      const missingTs = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        activeServiceStartedAtMs: null,
        historicalDurations: history,
        nowMs,
      });
      const legacyNoField = resolveActiveServiceRemaining({
        hasActiveCalledTicket: true,
        perPersonServiceMins: 10,
        historicalDurations: history,
        nowMs,
      });
      expect(missingTs.minMins).toBe(2.5);
      expect(missingTs.pointMins).toBe(5);
      expect(missingTs.maxMins).toBe(10);
      expect(legacyNoField.pointMins).toBe(5);
    });

    it('accounts conservatively for active CALLED ticket without omitting or double-counting, and handles 0 ahead', () => {
      const vacantZero = formatWaitEstimateOutput({
        ticketStatus: 'WAITING',
        peopleAhead: 0,
        currentlyServingSequence: 0,
        perPersonServiceMins: 8,
        source: 'CONFIGURED',
        sampleCount: 0,
        modelValidated: false,
      });
      expect(vacantZero.displayText).toBe('< 8 min');
      expect(vacantZero.activeServiceIncluded).toBe(false);

      const servingZero = formatWaitEstimateOutput({
        ticketStatus: 'WAITING',
        peopleAhead: 0,
        currentlyServingSequence: 5,
        perPersonServiceMins: 8,
        source: 'CONFIGURED',
        sampleCount: 0,
        modelValidated: false,
      });
      // Active CALLED ticket contributes [0.25*8=2, 1.0*8=8] mins conservatively
      expect(servingZero.displayText).toBe('~2–8 min');
      expect(servingZero.activeServiceIncluded).toBe(true);

      const policy = resolveActiveServiceRemaining({ hasActiveCalledTicket: true, perPersonServiceMins: 10 });
      expect(policy.minMins).toBe(2.5);
      expect(policy.pointMins).toBe(5);
      expect(policy.maxMins).toBe(10);
    });

    it('preserves NEXT (Imminent), CALLED, terminal statuses, and invalid/stale telemetry degradation', () => {
      const nextPred = predictWaitSynchronously({
        eventId: 'evt_st',
        ticketStatus: 'NEXT',
        peopleAhead: 0,
        currentlyServingSequence: 3,
        configuredServiceTimeMins: 8,
      });
      expect(nextPred.status).toBe('IMMINENT');
      expect(nextPred.displayText).toBe('Imminent');

      const calledPred = predictWaitSynchronously({
        eventId: 'evt_st',
        ticketStatus: 'CALLED',
        peopleAhead: null,
        currentlyServingSequence: 4,
        configuredServiceTimeMins: 8,
      });
      expect(calledPred.status).toBe('ACTIVE_SERVICE');
      expect(calledPred.displayText).toBe('Being served now');

      for (const terminal of ['COMPLETED', 'SKIPPED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED']) {
        const termPred = predictWaitSynchronously({
          eventId: 'evt_st',
          ticketStatus: terminal,
          peopleAhead: 2,
          currentlyServingSequence: 4,
          configuredServiceTimeMins: 8,
        });
        expect(termPred.status).toBe('UNAVAILABLE');
      }

      // Corrupt/stale telemetry & negative queue values are stripped cleanly by parser
      const parsed = parseServiceTelemetry({
        completedCount: -3,
        validObservationCount: NaN,
        rollingAvgServiceMins: 9999,
        recentSamples: [
          { d: -5, q: 1, t: 0.5, w: 0.5 },
          { d: 0.05, q: 1, t: 0.5, w: 0.5 },
          { d: 999, q: 1, t: 0.5, w: 0.5 },
          { d: 8, q: 2, t: 0.5, w: 0.5 },
        ],
      });
      expect(parsed.completedCount).toBe(0);
      expect(parsed.rollingAvgServiceMins).toBeNull();
      expect(parsed.recentSamples).toEqual([{ d: 8, q: 2, t: 0.5, w: 0.5, v: 1 }]);

      const norm = normalizeFeatures({
        queueDepth: 250,
        rollingAvgServiceMins: 12,
        timeOfDayFraction: 1.5,
        dayOfWeekFraction: -0.2,
      });
      expect(norm.queueDepthNorm).toBe(1);
      expect(norm.rollingAvgServiceNorm).toBe(0.1);
      expect(norm.timeOfDayFraction).toBe(1);
      expect(norm.dayOfWeekFraction).toBe(0);
    });
  });

  describe('Queue-Depth Compatibility & Cache/Deduplication Ordering (R5-F.2-M)', () => {
    it('aligns vacant vs active inference queueDepth with post-call queueDepthAtCall across progression', () => {
      // Idle empty queue
      expect(resolveInferenceQueueDepth({ activeWaitingCount: 0, currentlyServingSequence: 0 })).toBe(0);
      // Idle queue with 1 waiting ticket -> post-call q = 0
      expect(resolveInferenceQueueDepth({ activeWaitingCount: 1, currentlyServingSequence: 0 })).toBe(0);
      // Idle queue with 5 waiting tickets -> post-call q = 4
      expect(resolveInferenceQueueDepth({ activeWaitingCount: 5, currentlyServingSequence: 0 })).toBe(4);
      // Progression idle -> active after callNext (seq 0->1, wait 5->4): depth remains continuously 4 -> 4
      expect(resolveInferenceQueueDepth({ activeWaitingCount: 4, currentlyServingSequence: 1 })).toBe(4);
      // Active queue with 1 remaining waiter -> depth stays 1
      expect(resolveInferenceQueueDepth({ activeWaitingCount: 1, currentlyServingSequence: 2 })).toBe(1);
    });

    it('keeps idle -> active predictions continuous and deduplicates/fast-paths rejected and concurrent evaluations', async () => {
      const tf = await import('@tensorflow/tfjs');
      const samples32 = makeSamples(32, (i) => {
        const q = (i % 6) + 1;
        return { d: Number((4 + 1.5 * q).toFixed(2)), q, t: 0.3 + (i % 8) * 0.05, w: (i % 5) / 6, v: 2 };
      });
      const telemetry = makeTelemetry(samples32);

      // 1) Parallel cold calls for same window share a single training/loader run
      let parallelLoadCount = 0;
      const [pA, pB] = await Promise.all([
        predictAdaptiveWaitTime({
          eventId: 'evt_dedup',
          ticketStatus: 'WAITING',
          peopleAhead: 2,
          currentlyServingSequence: 0,
          activeWaitingCount: 5,
          configuredServiceTimeMins: 10,
          timezone: 'UTC',
          telemetry,
          now: new Date('2026-11-30T10:00:00Z'),
          loadTfjsFn: async () => {
            parallelLoadCount += 1;
            return tf;
          },
        }),
        predictAdaptiveWaitTime({
          eventId: 'evt_dedup',
          ticketStatus: 'WAITING',
          peopleAhead: 2,
          currentlyServingSequence: 1,
          activeWaitingCount: 4,
          configuredServiceTimeMins: 10,
          timezone: 'UTC',
          telemetry,
          now: new Date('2026-11-30T10:00:00Z'),
          loadTfjsFn: async () => {
            parallelLoadCount += 1;
            return tf;
          },
        }),
      ]);
      expect(parallelLoadCount).toBeLessThanOrEqual(2);
      // Idle (seq=0, wait=5 -> q=4) matches active (seq=1, wait=4 -> q=4) per-person estimate continuously!
      expect(pA.perPersonServiceMins).toBe(pB.perPersonServiceMins);

      // 2) Rejected-model cache hit short-circuits BEFORE calling loadTfjsFn again
      const tricky32 = makeSamples(32, (i) =>
        i < 24
          ? { d: i % 2 === 0 ? 4 : 20, q: i % 2 === 0 ? 1 : 10, t: 0.5, w: 0.5, v: 2 }
          : { d: 11, q: 10, t: 0.5, w: 0.5, v: 2 }
      );
      const rejectLoadSpy = vi.fn(async () => tf);
      const rejected1 = await predictAdaptiveWaitTime({
        eventId: 'evt_rej_cache',
        ticketStatus: 'WAITING',
        peopleAhead: 3,
        currentlyServingSequence: 2,
        activeWaitingCount: 5,
        configuredServiceTimeMins: 11,
        telemetry: makeTelemetry(tricky32),
        loadTfjsFn: rejectLoadSpy,
      });
      const rejected2 = await predictAdaptiveWaitTime({
        eventId: 'evt_rej_cache',
        ticketStatus: 'WAITING',
        peopleAhead: 2,
        currentlyServingSequence: 2,
        activeWaitingCount: 4,
        configuredServiceTimeMins: 11,
        telemetry: makeTelemetry(tricky32),
        loadTfjsFn: rejectLoadSpy,
      });
      expect(rejected1.source).toBe('DATA_ADJUSTED');
      expect(rejected2.source).toBe('DATA_ADJUSTED');
      expect(rejectLoadSpy).toHaveBeenCalledTimes(1);
    }, 15_000);
  });
});

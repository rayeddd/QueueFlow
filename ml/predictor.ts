import {
  clamp,
  computeEventTimeFeatures,
  createEmptyServiceTelemetry,
  estimateStatisticalServiceDuration,
  formatWaitEstimateOutput,
  getCompatibleTelemetrySamples,
  MAX_SERVICE_MINS_NORM,
  MIN_VALID_SERVICE_MINS,
  normalizeFeatures,
  parseServiceTelemetry,
  resolveInferenceQueueDepth,
  STATISTICAL_MIN_OBSERVATIONS,
  TELEMETRY_SCHEMA_VERSION,
  TFJS_MIN_OBSERVATIONS,
  type ServiceSample,
  type ServiceTelemetryData,
  type WaitTimePrediction,
} from './features';

export type TfjsModule = typeof import('@tensorflow/tfjs');

export interface PredictWaitInput {
  eventId: string;
  ticketStatus: string;
  peopleAhead: number | null;
  currentlyServingSequence: number;
  activeWaitingCount?: number | null;
  activeServiceStartedAtMs?: number | null;
  configuredServiceTimeMins: number | null;
  timezone?: string | null;
  telemetry?: ServiceTelemetryData | null;
  now?: Date;
  loadTfjsFn?: () => Promise<TfjsModule>;
}

interface CachedTfModelEvaluation {
  signature: string;
  validated: boolean;
  valMaeMins: number;
  /** Learned weights in [queueDepthNorm, rollingAvgServiceNorm, timeOfDayFraction, dayOfWeekFraction] space + bias */
  weights: [number, number, number, number];
  bias: number;
}

const MAX_CACHE_ENTRIES = 16;
const evaluationCache = new Map<string, CachedTfModelEvaluation>();
const pendingEvaluations = new Map<string, Promise<CachedTfModelEvaluation>>();

export function _clearPredictionCacheForTesting(): void {
  evaluationCache.clear();
  pendingEvaluations.clear();
}

function defaultLoadTfjs(): Promise<TfjsModule> {
  return import('@tensorflow/tfjs');
}

function computeVariance(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  let sumSq = 0;
  for (const v of values) {
    const diff = v - mean;
    sumSq += diff * diff;
  }
  return sumSq / values.length;
}

function buildTelemetrySignature(
  eventId: string,
  samples: ServiceSample[],
  configuredServiceTimeMins: number | null
): string {
  // Hash every tuple in the window so front evictions or mid-window changes always invalidate cache
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const parts = [
      Math.round(s.d * 100),
      Math.round(s.q),
      Math.round(s.t * 10000),
      Math.round(s.w * 10000),
      s.v ?? 1,
    ];
    for (const p of parts) {
      h1 = Math.imul(h1 ^ p, 16777619) >>> 0;
      h2 = Math.imul(h2 + p + i, 2654435761) >>> 0;
    }
  }
  return `${eventId}|v=${TELEMETRY_SCHEMA_VERSION}|n=${samples.length}|h=${h1.toString(16)}:${h2.toString(16)}|cfg=${configuredServiceTimeMins ?? 'null'}`;
}

/**
 * Synchronous deterministic estimator covering Tier 1 (0-4 observations) and
 * Tier 2 (5-29 observations, plus compatible fallback) without importing TensorFlow.js.
 */
export function predictWaitSynchronously(input: PredictWaitInput): WaitTimePrediction {
  const telemetry = input.telemetry ? parseServiceTelemetry(input.telemetry) : createEmptyServiceTelemetry();
  const validCount = telemetry.recentSamples.length;
  const historicalDurations = telemetry.recentSamples.map((s) => s.d);
  const nowMs = (input.now ?? new Date()).getTime();
  const configured =
    typeof input.configuredServiceTimeMins === 'number' &&
    Number.isFinite(input.configuredServiceTimeMins) &&
    input.configuredServiceTimeMins > 0
      ? input.configuredServiceTimeMins
      : null;

  if (validCount < STATISTICAL_MIN_OBSERVATIONS) {
    return formatWaitEstimateOutput({
      ticketStatus: input.ticketStatus,
      peopleAhead: input.peopleAhead,
      currentlyServingSequence: input.currentlyServingSequence,
      perPersonServiceMins: configured,
      source: 'CONFIGURED',
      sampleCount: validCount,
      modelValidated: false,
      activeServiceStartedAtMs: input.activeServiceStartedAtMs,
      historicalDurations,
      nowMs,
    });
  }

  const stat = estimateStatisticalServiceDuration(telemetry.recentSamples, configured);
  if (!stat) {
    return formatWaitEstimateOutput({
      ticketStatus: input.ticketStatus,
      peopleAhead: input.peopleAhead,
      currentlyServingSequence: input.currentlyServingSequence,
      perPersonServiceMins: configured,
      source: 'CONFIGURED',
      sampleCount: validCount,
      modelValidated: false,
      activeServiceStartedAtMs: input.activeServiceStartedAtMs,
      historicalDurations,
      nowMs,
    });
  }

  return formatWaitEstimateOutput({
    ticketStatus: input.ticketStatus,
    peopleAhead: input.peopleAhead,
    currentlyServingSequence: input.currentlyServingSequence,
    perPersonServiceMins: stat.perPersonServiceMins,
    marginPerPersonMins: stat.spreadMins,
    source: 'DATA_ADJUSTED',
    sampleCount: validCount,
    modelValidated: false,
    activeServiceStartedAtMs: input.activeServiceStartedAtMs,
    historicalDurations,
    nowMs,
  });
}

function predictFromLinearWeights(
  tf: TfjsModule,
  weights: [number, number, number, number],
  bias: number,
  normalized: [number, number, number, number]
): number {
  return tf.tidy(() => {
    const x = tf.tensor2d([normalized], [1, 4]);
    const w = tf.tensor2d(weights.map((v) => [v]), [4, 1]);
    const b = tf.scalar(bias);
    const out = x.matMul(w).add(b);
    const val = out.dataSync()[0];
    return val * MAX_SERVICE_MINS_NORM;
  });
}

async function trainAndValidateTfjsModel(params: {
  tf: TfjsModule;
  samples: ServiceSample[];
  configuredServiceTimeMins: number | null;
  signature: string;
}): Promise<CachedTfModelEvaluation> {
  const { tf, samples, configuredServiceTimeMins } = params;

  if (samples.length < TFJS_MIN_OBSERVATIONS) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  // Chronological 80 / 20 train-validation split (at least 24 train / 6 holdout observations)
  const splitIdx = Math.min(samples.length - 6, Math.max(24, Math.floor(samples.length * 0.8)));
  if (splitIdx < 24 || samples.length - splitIdx < 6) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  const durations = samples.map((s) => s.d);

  // Build causal inputs sequentially (sample i depends strictly on observations 0..i-1)
  const featureRows: Array<[number, number, number, number]> = [];
  const targetNorms: number[] = [];
  let runningTotal = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const priorAvg =
      i === 0 ? configuredServiceTimeMins ?? s.d : runningTotal / i;
    const norm = normalizeFeatures({
      queueDepth: s.q,
      rollingAvgServiceMins: priorAvg,
      timeOfDayFraction: s.t,
      dayOfWeekFraction: s.w,
    });
    featureRows.push([
      norm.queueDepthNorm,
      norm.rollingAvgServiceNorm,
      norm.timeOfDayFraction,
      norm.dayOfWeekFraction,
    ]);
    targetNorms.push(clamp(s.d, MIN_VALID_SERVICE_MINS, MAX_SERVICE_MINS_NORM) / MAX_SERVICE_MINS_NORM);
    runningTotal += s.d;
  }

  // Compute training variance and column masks strictly from training slice (zero holdout inspection)
  const trainRawRows = featureRows.slice(0, splitIdx);
  const trainDurations = durations.slice(0, splitIdx);
  const durVar = computeVariance(trainDurations);
  const activeMask: [number, number, number, number] = [
    computeVariance(trainRawRows.map((r) => r[0])) > 1e-6 ? 1 : 0,
    computeVariance(trainRawRows.map((r) => r[1])) > 1e-6 ? 1 : 0,
    computeVariance(trainRawRows.map((r) => r[2])) > 1e-6 ? 1 : 0,
    computeVariance(trainRawRows.map((r) => r[3])) > 1e-6 ? 1 : 0,
  ];
  const hasPredictorVariance = activeMask.some((m) => m === 1);

  if (durVar <= 1e-4 || !hasPredictorVariance) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  const applyMask = (r: [number, number, number, number]): [number, number, number, number] => [
    r[0] * activeMask[0],
    r[1] * activeMask[1],
    r[2] * activeMask[2],
    r[3] * activeMask[3],
  ];
  const trainX = trainRawRows.map(applyMask);
  const trainY = targetNorms.slice(0, splitIdx);
  const valSamples = samples.slice(splitIdx);
  const valX = featureRows.slice(splitIdx).map(applyMask);

  // Baseline MAE on held-out chronological window using Tier 2 estimator fit on train slice only
  const trainStat = estimateStatisticalServiceDuration(
    samples.slice(0, splitIdx),
    configuredServiceTimeMins
  );
  if (!trainStat) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  const statValMae =
    valSamples.reduce((acc, s) => acc + Math.abs(s.d - trainStat.perPersonServiceMins), 0) /
    valSamples.length;
  if (!Number.isFinite(statValMae) || statValMae <= 0.05) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  await tf.ready();

  // Compact regularized linear regression: 5 total parameters (avoids overfitting on 20-40 rows)
  const model = tf.sequential({
    layers: [
      tf.layers.dense({
        units: 1,
        inputShape: [4],
        useBias: true,
        kernelInitializer: 'zeros',
        biasInitializer: 'zeros',
        kernelRegularizer: tf.regularizers.l2({ l2: 0.0005 }),
      }),
    ],
  });

  const optimizer = tf.train.adam(0.01);
  model.compile({
    optimizer,
    loss: 'meanAbsoluteError',
  });

  const xsTensor = tf.tensor2d(trainX, [trainX.length, 4]);
  const ysTensor = tf.tensor2d(
    trainY.map((v) => [v]),
    [trainY.length, 1]
  );

  let learnedWeights: [number, number, number, number] = [0, 0, 0, 0];
  let learnedBias = 0;

  try {
    await model.fit(xsTensor, ysTensor, {
      epochs: 80,
      batchSize: Math.min(8, trainX.length),
      shuffle: false,
      verbose: 0,
    });

    const [kernelTensor, biasTensor] = model.layers[0].getWeights();
    const rawW = Array.from(kernelTensor.dataSync());
    const rawB = biasTensor.dataSync()[0] ?? 0;

    learnedWeights = [
      (rawW[0] ?? 0) * activeMask[0],
      (rawW[1] ?? 0) * activeMask[1],
      (rawW[2] ?? 0) * activeMask[2],
      (rawW[3] ?? 0) * activeMask[3],
    ];
    learnedBias = Number.isFinite(rawB) ? rawB : 0;
  } finally {
    xsTensor.dispose();
    ysTensor.dispose();
    model.dispose();
    optimizer.dispose();
  }

  if (
    !learnedWeights.every((v) => Number.isFinite(v)) ||
    !Number.isFinite(learnedBias)
  ) {
    return {
      signature: params.signature,
      validated: false,
      valMaeMins: Number.POSITIVE_INFINITY,
      weights: [0, 0, 0, 0],
      bias: 0,
    };
  }

  let tfjsErrorSum = 0;
  for (let i = 0; i < valSamples.length; i++) {
    const predMins = predictFromLinearWeights(tf, learnedWeights, learnedBias, valX[i]);
    if (!Number.isFinite(predMins) || predMins < MIN_VALID_SERVICE_MINS || predMins > MAX_SERVICE_MINS_NORM) {
      return {
        signature: params.signature,
        validated: false,
        valMaeMins: Number.POSITIVE_INFINITY,
        weights: [0, 0, 0, 0],
        bias: 0,
      };
    }
    tfjsErrorSum += Math.abs(valSamples[i].d - predMins);
  }
  const tfjsValMae = tfjsErrorSum / valSamples.length;

  // Strict superiority gate: require >=5% relative and >=0.1m MAE improvement over Tier 2 (no ties)
  const validated =
    Number.isFinite(tfjsValMae) &&
    tfjsValMae < statValMae &&
    tfjsValMae <= statValMae * 0.95 &&
    statValMae - tfjsValMae >= 0.1;

  return {
    signature: params.signature,
    validated,
    valMaeMins: tfjsValMae,
    weights: learnedWeights,
    bias: learnedBias,
  };
}

/**
 * Adaptive 3-tier wait-time prediction engine:
 * - 0-4 observations: Configured host baseline (TFJS never loaded).
 * - 5-29 observations: Robust EWMA + shrinkage estimator (TFJS never loaded).
 * - 30+ observations: Lazy TensorFlow.js evaluation gated by chronological holdout MAE vs Tier 2.
 * Always falls back safely to deterministic/statistical estimates on any failure.
 */
export async function predictAdaptiveWaitTime(input: PredictWaitInput): Promise<WaitTimePrediction> {
  const baselineOrStat = predictWaitSynchronously(input);

  // Skip ML unless ticket is WAITING, queue depth semantics are available, and >= 30 compatible samples exist
  if (
    input.ticketStatus !== 'WAITING' ||
    typeof input.peopleAhead !== 'number' ||
    typeof input.activeWaitingCount !== 'number' ||
    !Number.isFinite(input.activeWaitingCount) ||
    input.activeWaitingCount < 0
  ) {
    return baselineOrStat;
  }

  const telemetry = input.telemetry ? parseServiceTelemetry(input.telemetry) : createEmptyServiceTelemetry();
  const compatibleSamples = getCompatibleTelemetrySamples(telemetry);
  if (compatibleSamples.length < TFJS_MIN_OBSERVATIONS) {
    return baselineOrStat;
  }

  const historicalDurations = telemetry.recentSamples.map((s) => s.d);
  const nowMs = (input.now ?? new Date()).getTime();
  const configured =
    typeof input.configuredServiceTimeMins === 'number' &&
    Number.isFinite(input.configuredServiceTimeMins) &&
    input.configuredServiceTimeMins > 0
      ? input.configuredServiceTimeMins
      : null;

  const stat = estimateStatisticalServiceDuration(telemetry.recentSamples, configured);
  if (!stat) {
    return baselineOrStat;
  }

  try {
    const signature = buildTelemetrySignature(
      input.eventId,
      compatibleSamples,
      configured
    );

    const existingCached = evaluationCache.get(signature);
    if (existingCached && !existingCached.validated) {
      return baselineOrStat;
    }

    const loadTf = input.loadTfjsFn ?? defaultLoadTfjs;
    const tf = await loadTf();
    if (!tf || typeof tf.tensor2d !== 'function' || typeof tf.tidy !== 'function') {
      return baselineOrStat;
    }

    let cached = existingCached ?? evaluationCache.get(signature);
    if (cached) {
      // Refresh LRU position without altering cached validation weights
      evaluationCache.delete(signature);
      evaluationCache.set(signature, cached);
      if (!cached.validated) {
        return baselineOrStat;
      }
    } else {
      let pending = pendingEvaluations.get(signature);
      if (!pending) {
        pending = trainAndValidateTfjsModel({
          tf,
          samples: compatibleSamples,
          configuredServiceTimeMins: configured,
          signature,
        }).finally(() => {
          pendingEvaluations.delete(signature);
        });
        pendingEvaluations.set(signature, pending);
      }

      cached = await pending;
      if (!evaluationCache.has(signature) && evaluationCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = evaluationCache.keys().next().value;
        if (oldestKey) evaluationCache.delete(oldestKey);
      }
      evaluationCache.set(signature, cached);
    }

    if (!cached.validated) {
      return baselineOrStat;
    }

    const compatibleAvg =
      compatibleSamples.reduce((sum, s) => sum + s.d, 0) / compatibleSamples.length;
    const timeFeatures = computeEventTimeFeatures(input.timezone, input.now);
    const currentNorm = normalizeFeatures({
      queueDepth: resolveInferenceQueueDepth({
        activeWaitingCount: input.activeWaitingCount,
        currentlyServingSequence: input.currentlyServingSequence,
      }),
      rollingAvgServiceMins: Number.isFinite(compatibleAvg) ? compatibleAvg : stat.ewmaMins,
      timeOfDayFraction: timeFeatures.timeOfDayFraction,
      dayOfWeekFraction: timeFeatures.dayOfWeekFraction,
    });

    const predMins = predictFromLinearWeights(tf, cached.weights, cached.bias, [
      currentNorm.queueDepthNorm,
      currentNorm.rollingAvgServiceNorm,
      currentNorm.timeOfDayFraction,
      currentNorm.dayOfWeekFraction,
    ]);

    // Physical bounds & divergence sanity guard against stat baseline
    if (
      !Number.isFinite(predMins) ||
      predMins < MIN_VALID_SERVICE_MINS ||
      predMins > MAX_SERVICE_MINS_NORM ||
      predMins < stat.perPersonServiceMins * 0.45 ||
      predMins > stat.perPersonServiceMins * 2.2
    ) {
      return baselineOrStat;
    }

    const errorMargin = clamp(cached.valMaeMins * 1.25, 0.5, predMins * 0.45);
    return formatWaitEstimateOutput({
      ticketStatus: input.ticketStatus,
      peopleAhead: input.peopleAhead,
      currentlyServingSequence: input.currentlyServingSequence,
      perPersonServiceMins: predMins,
      marginPerPersonMins: errorMargin,
      source: 'ML_ASSISTED',
      sampleCount: compatibleSamples.length,
      modelValidated: true,
      activeServiceStartedAtMs: input.activeServiceStartedAtMs,
      historicalDurations,
      nowMs,
    });
  } catch {
    // Transparent fallback to Tier 2/Tier 1 on TFJS load, backend, or tensor failures
    return baselineOrStat;
  }
}


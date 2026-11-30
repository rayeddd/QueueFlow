import { getEventLocalTime } from '../src/lib/appointments/schedule';

export const MIN_VALID_SERVICE_MINS = 0.25;
export const MAX_VALID_SERVICE_MINS = 180;
export const MAX_RECENT_TELEMETRY_SAMPLES = 40;
export const STATISTICAL_MIN_OBSERVATIONS = 5;
export const TFJS_MIN_OBSERVATIONS = 30;
export const TELEMETRY_SCHEMA_VERSION = 2;
export const MIN_CONDITIONAL_SURVIVORS = 3;

export const MAX_QUEUE_DEPTH_NORM = 50;
export const MAX_SERVICE_MINS_NORM = 120;

export interface ServiceSample {
  /** Observed service duration in minutes (resolvedAt - calledAt). */
  d: number;
  /** Session active waiting count remaining when service began (callNext post-decrement). */
  q: number;
  /** Event-local time-of-day fraction [0, 1) when service began. */
  t: number;
  /** Event-local day-of-week fraction [0, 1] when service began. */
  w: number;
  /** Feature schema version (2 = aligned session activeWaitingCount post-call; 1/absent = legacy). */
  v?: number;
}

export interface ServiceTelemetryData {
  schemaVersion?: number;
  completedCount: number;
  validObservationCount: number;
  totalValidServiceMins: number;
  rollingAvgServiceMins: number | null;
  recentSamples: ServiceSample[];
}

export type PredictionSource = 'CONFIGURED' | 'DATA_ADJUSTED' | 'ML_ASSISTED';

export type PredictionSourceLabel =
  | 'Configured estimate'
  | 'Data-adjusted estimate'
  | 'ML-assisted estimate';

export interface ActiveServiceRemainingEstimate {
  hasActiveCalledTicket: boolean;
  minMins: number;
  pointMins: number;
  maxMins: number;
  policyNote: string;
}

export interface WaitTimePrediction {
  status: 'ESTIMATED' | 'IMMINENT' | 'ACTIVE_SERVICE' | 'UNAVAILABLE';
  source: PredictionSource | null;
  sourceLabel: PredictionSourceLabel | null;
  displayText: string;
  rangeMins: { min: number; max: number; point: number } | null;
  perPersonServiceMins: number | null;
  sampleCount: number;
  modelValidated: boolean;
  activeServiceIncluded: boolean;
}

export interface NormalizedWaitFeatures {
  queueDepthNorm: number;
  rollingAvgServiceNorm: number;
  timeOfDayFraction: number;
  dayOfWeekFraction: number;
}

export interface StatisticalDurationEstimate {
  perPersonServiceMins: number;
  spreadMins: number;
  ewmaMins: number;
  validSampleCount: number;
}

export function createEmptyServiceTelemetry(): ServiceTelemetryData {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    completedCount: 0,
    validObservationCount: 0,
    totalValidServiceMins: 0,
    rollingAvgServiceMins: null,
    recentSamples: [],
  };
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function parseServiceTelemetry(raw: unknown): ServiceTelemetryData {
  if (!raw || typeof raw !== 'object') {
    return createEmptyServiceTelemetry();
  }
  const obj = raw as Record<string, unknown>;
  const rawSamples = Array.isArray(obj.recentSamples) ? obj.recentSamples : [];
  const docSchemaVersion =
    typeof obj.schemaVersion === 'number' &&
    Number.isInteger(obj.schemaVersion) &&
    obj.schemaVersion >= 1
      ? obj.schemaVersion
      : rawSamples.length > 0
      ? 1
      : TELEMETRY_SCHEMA_VERSION;
  const completedCount =
    typeof obj.completedCount === 'number' && Number.isFinite(obj.completedCount) && obj.completedCount >= 0
      ? Math.floor(obj.completedCount)
      : 0;
  const validObservationCount =
    typeof obj.validObservationCount === 'number' &&
    Number.isFinite(obj.validObservationCount) &&
    obj.validObservationCount >= 0
      ? Math.floor(obj.validObservationCount)
      : 0;
  const totalValidServiceMins =
    typeof obj.totalValidServiceMins === 'number' &&
    Number.isFinite(obj.totalValidServiceMins) &&
    obj.totalValidServiceMins >= 0
      ? obj.totalValidServiceMins
      : 0;
  const rollingAvgServiceMins =
    typeof obj.rollingAvgServiceMins === 'number' &&
    Number.isFinite(obj.rollingAvgServiceMins) &&
    obj.rollingAvgServiceMins >= MIN_VALID_SERVICE_MINS &&
    obj.rollingAvgServiceMins <= MAX_VALID_SERVICE_MINS
      ? obj.rollingAvgServiceMins
      : null;

  const recentSamples: ServiceSample[] = [];
  for (const s of rawSamples) {
    if (!s || typeof s !== 'object') continue;
    const item = s as Record<string, unknown>;
    if (
      typeof item.d === 'number' &&
      Number.isFinite(item.d) &&
      item.d >= MIN_VALID_SERVICE_MINS &&
      item.d <= MAX_VALID_SERVICE_MINS &&
      typeof item.q === 'number' &&
      Number.isFinite(item.q) &&
      item.q >= 0 &&
      typeof item.t === 'number' &&
      Number.isFinite(item.t) &&
      item.t >= 0 &&
      item.t <= 1 &&
      typeof item.w === 'number' &&
      Number.isFinite(item.w) &&
      item.w >= 0 &&
      item.w <= 1
    ) {
      const sampleVersion =
        typeof item.v === 'number' && Number.isInteger(item.v) && item.v >= 1
          ? item.v
          : docSchemaVersion;
      recentSamples.push({
        d: item.d,
        q: Math.max(0, Math.round(item.q)),
        t: item.t,
        w: item.w,
        v: sampleVersion,
      });
    }
  }

  return {
    schemaVersion: docSchemaVersion,
    completedCount,
    validObservationCount,
    totalValidServiceMins,
    rollingAvgServiceMins,
    recentSamples: recentSamples.slice(-MAX_RECENT_TELEMETRY_SAMPLES),
  };
}

/**
 * Returns only samples tagged with the current compatible feature schema (`TELEMETRY_SCHEMA_VERSION`).
 * Legacy unversioned (`v: 1`) samples are excluded from schema-v2 queue-depth regression without being altered.
 */
export function getCompatibleTelemetrySamples(telemetry: ServiceTelemetryData): ServiceSample[] {
  return telemetry.recentSamples.filter((s) => s.v === TELEMETRY_SCHEMA_VERSION);
}

export function resolveSafeTimezone(timezone?: string | null): string {
  const candidate = typeof timezone === 'string' && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function computeEventTimeFeatures(
  timezone?: string | null,
  now: Date = new Date()
): { timeOfDayFraction: number; dayOfWeekFraction: number } {
  const tz = resolveSafeTimezone(timezone);
  const local = getEventLocalTime(tz, now);
  return {
    timeOfDayFraction: clamp(local.minutes / 1440, 0, 1),
    dayOfWeekFraction: clamp(local.dayOfWeek / 6, 0, 1),
  };
}

/**
 * Aligns live session waiting count to `callNext`'s post-decrement `queueDepthAtCall`:
 * when active service is underway (`currentlyServingSequence > 0`), remaining waiting count
 * already matches; when vacant (`<= 0`), calling the head ticket leaves `max(0, waiting - 1)`.
 */
export function resolveInferenceQueueDepth(params: {
  activeWaitingCount: number;
  currentlyServingSequence: number;
}): number {
  const waiting = Number.isFinite(params.activeWaitingCount)
    ? Math.max(0, Math.round(params.activeWaitingCount))
    : 0;
  const hasActiveService =
    Number.isFinite(params.currentlyServingSequence) && params.currentlyServingSequence > 0;
  return hasActiveService ? waiting : Math.max(0, waiting - 1);
}

export function normalizeFeatures(params: {
  queueDepth: number;
  rollingAvgServiceMins: number;
  timeOfDayFraction: number;
  dayOfWeekFraction: number;
}): NormalizedWaitFeatures {
  return {
    queueDepthNorm: clamp(params.queueDepth, 0, MAX_QUEUE_DEPTH_NORM) / MAX_QUEUE_DEPTH_NORM,
    rollingAvgServiceNorm:
      clamp(params.rollingAvgServiceMins, MIN_VALID_SERVICE_MINS, MAX_SERVICE_MINS_NORM) /
      MAX_SERVICE_MINS_NORM,
    timeOfDayFraction: clamp(params.timeOfDayFraction, 0, 1),
    dayOfWeekFraction: clamp(params.dayOfWeekFraction, 0, 1),
  };
}

/**
 * Tier 2 statistical estimator (5-29 observations, also fallback for Tier 3).
 *
 * Uses symmetric Winsorized EWMA (alpha = 0.32) over chronological valid durations:
 * - Continuously clamps both lower-tail (`max(0.25, 0.55 * ewma)`) and upper-tail
 *   (`max(1.65 * ewma, ewma + 3)`) extreme observations per step, eliminating both
 *   lower-tail volatility and upper-threshold discontinuities.
 * - Sustained slower or faster regimes shift the envelope every step and converge smoothly
 *   within 4-8 completions; trade-off is modest (~3-5 step) damping lag on sharp >1.65x jumps.
 * - Shrinks smoothly toward configured host baseline (`priorWeight = 3`).
 */
export function estimateStatisticalServiceDuration(
  samples: ServiceSample[],
  configuredServiceTimeMins: number | null
): StatisticalDurationEstimate | null {
  if (samples.length === 0) return null;

  const validDurations = samples
    .map((s) => s.d)
    .filter((d) => Number.isFinite(d) && d >= MIN_VALID_SERVICE_MINS && d <= MAX_VALID_SERVICE_MINS);

  if (validDurations.length === 0) return null;

  const hasPrior =
    typeof configuredServiceTimeMins === 'number' &&
    Number.isFinite(configuredServiceTimeMins) &&
    configuredServiceTimeMins > 0;

  let ewma = hasPrior ? configuredServiceTimeMins : validDurations[0];
  const alpha = 0.32;
  const residuals: number[] = [];

  for (const rawDuration of validDurations) {
    const lowerBound = Math.max(MIN_VALID_SERVICE_MINS, ewma * 0.55);
    const upperBound = Math.min(MAX_VALID_SERVICE_MINS, Math.max(ewma * 1.65, ewma + 3));
    const winsorized = clamp(rawDuration, lowerBound, upperBound);
    residuals.push(Math.abs(winsorized - ewma));
    ewma = alpha * winsorized + (1 - alpha) * ewma;
  }

  const n = validDurations.length;
  const priorWeight = 3;
  const shrunk = hasPrior
    ? (priorWeight * configuredServiceTimeMins + n * ewma) / (priorWeight + n)
    : ewma;

  const perPersonServiceMins = clamp(shrunk, MIN_VALID_SERVICE_MINS, MAX_SERVICE_MINS_NORM);

  // Compute robust recent dispersion using median absolute residual of latest 12 samples
  const recentResiduals = residuals.slice(-12).sort((a, b) => a - b);
  const mid = Math.floor(recentResiduals.length / 2);
  const medianAbsDev =
    recentResiduals.length === 0
      ? 0
      : recentResiduals.length % 2 === 1
      ? recentResiduals[mid]
      : (recentResiduals[mid - 1] + recentResiduals[mid]) / 2;

  const spreadMins = clamp(
    Math.max(medianAbsDev, perPersonServiceMins * 0.15),
    0.5,
    perPersonServiceMins * 0.45
  );

  return {
    perPersonServiceMins,
    spreadMins,
    ewmaMins: ewma,
    validSampleCount: n,
  };
}

function computeLinearQuantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const pos = clamp(q, 0, 1) * (sortedAsc.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedAsc[lo];
  const weight = pos - lo;
  return sortedAsc[lo] * (1 - weight) + sortedAsc[hi] * weight;
}

/**
 * Single-active-CALLED ticket remaining wait policy:
 * `getWaitPosition` counts strictly `WAITING` tickets (`peopleAhead`), excluding the 1 active
 * `CALLED` ticket currently being served (`currentlyServingSequence > 0`).
 *
 * When a non-PII `activeServiceStartedAtMs` timestamp and at least `STATISTICAL_MIN_OBSERVATIONS` (5)
 * historical service durations exist:
 * - If >= 3 historical services exceed elapsed time (`D > e`), uses empirical conditional remaining
 *   survival quantiles `[q25(D - e), q50(D - e), q75(D - e)]`.
 * - Once elapsed enters the right tail (`< 3` survivors beyond median/long-running overrun), retains a
 *   positive tail uncertainty band anchored to `s` rather than blindly subtracting `s - elapsed <= 0`.
 * Otherwise (legacy session without timestamp, invalid clock, or < 5 observations), retains the
 * conservative bounded fallback `[0.25, 1.0] * s` (point = `0.5 * s`).
 */
export function resolveActiveServiceRemaining(params: {
  hasActiveCalledTicket: boolean;
  perPersonServiceMins: number;
  activeServiceStartedAtMs?: number | null;
  historicalDurations?: number[];
  nowMs?: number;
}): ActiveServiceRemainingEstimate {
  if (!params.hasActiveCalledTicket) {
    return {
      hasActiveCalledTicket: false,
      minMins: 0,
      pointMins: 0,
      maxMins: 0,
      policyNote: 'Station vacant (no active CALLED ticket).',
    };
  }

  const s = params.perPersonServiceMins;
  const nowMs =
    typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const startedAtMs = params.activeServiceStartedAtMs;
  const validElapsed =
    typeof startedAtMs === 'number' &&
    Number.isFinite(startedAtMs) &&
    startedAtMs > 0 &&
    nowMs >= startedAtMs - 5_000
      ? Math.max(0, (nowMs - startedAtMs) / 60_000)
      : null;

  const validHistory = (params.historicalDurations ?? [])
    .filter((d) => typeof d === 'number' && Number.isFinite(d) && d >= MIN_VALID_SERVICE_MINS && d <= MAX_VALID_SERVICE_MINS)
    .sort((a, b) => a - b);

  if (
    validElapsed !== null &&
    validElapsed <= MAX_VALID_SERVICE_MINS * 4 &&
    validHistory.length >= STATISTICAL_MIN_OBSERVATIONS
  ) {
    const survivingRemaining = validHistory
      .filter((d) => d > validElapsed)
      .map((d) => d - validElapsed);

    if (survivingRemaining.length >= MIN_CONDITIONAL_SURVIVORS) {
      const q25 = computeLinearQuantile(survivingRemaining, 0.25);
      const q50 = computeLinearQuantile(survivingRemaining, 0.5);
      const q75 = computeLinearQuantile(survivingRemaining, 0.75);
      const minMins = clamp(Math.max(MIN_VALID_SERVICE_MINS, q25), MIN_VALID_SERVICE_MINS, MAX_SERVICE_MINS_NORM);
      const pointMins = clamp(Math.max(minMins, q50), minMins, MAX_SERVICE_MINS_NORM);
      const maxMins = clamp(Math.max(pointMins + 0.5, q75), pointMins, MAX_SERVICE_MINS_NORM);
      return {
        hasActiveCalledTicket: true,
        minMins,
        pointMins,
        maxMins,
        policyNote: 'Conditional survival quantiles given elapsed active service duration.',
      };
    }

    const isLongOverrun = validElapsed > s * 1.5;
    const minFactor = isLongOverrun ? 0.35 : 0.25;
    const pointFactor = isLongOverrun ? 0.7 : 0.5;
    const maxFactor = isLongOverrun ? 1.15 : 0.85;
    const minMins = clamp(Math.max(0.5, s * minFactor), MIN_VALID_SERVICE_MINS, MAX_SERVICE_MINS_NORM);
    const pointMins = clamp(Math.max(minMins + 0.25, s * pointFactor), minMins, MAX_SERVICE_MINS_NORM);
    const maxMins = clamp(Math.max(pointMins + 0.5, s * maxFactor), pointMins, MAX_SERVICE_MINS_NORM);
    return {
      hasActiveCalledTicket: true,
      minMins,
      pointMins,
      maxMins,
      policyNote: isLongOverrun
        ? 'Extended tail uncertainty band for long-running active service without blind subtraction.'
        : 'Right-tail uncertainty band for active service past empirical median.',
    };
  }

  return {
    hasActiveCalledTicket: true,
    minMins: s * 0.25,
    pointMins: s * 0.5,
    maxMins: s,
    policyNote:
      'Conservative 0.25x–1.0x active CALLED fallback (missing start timestamp or < 5 observations).',
  };
}

export function formatWaitEstimateOutput(params: {
  ticketStatus: string;
  peopleAhead: number | null;
  currentlyServingSequence: number;
  perPersonServiceMins: number | null;
  marginPerPersonMins?: number;
  source: PredictionSource | null;
  sampleCount: number;
  modelValidated: boolean;
  activeServiceStartedAtMs?: number | null;
  historicalDurations?: number[];
  nowMs?: number;
}): WaitTimePrediction {
  const status = params.ticketStatus;

  if (status === 'NEXT') {
    return {
      status: 'IMMINENT',
      source: null,
      sourceLabel: null,
      displayText: 'Imminent',
      rangeMins: null,
      perPersonServiceMins: params.perPersonServiceMins,
      sampleCount: params.sampleCount,
      modelValidated: params.modelValidated,
      activeServiceIncluded: false,
    };
  }

  if (status === 'CALLED') {
    return {
      status: 'ACTIVE_SERVICE',
      source: null,
      sourceLabel: null,
      displayText: 'Being served now',
      rangeMins: null,
      perPersonServiceMins: params.perPersonServiceMins,
      sampleCount: params.sampleCount,
      modelValidated: params.modelValidated,
      activeServiceIncluded: false,
    };
  }

  if (status !== 'WAITING') {
    return {
      status: 'UNAVAILABLE',
      source: null,
      sourceLabel: null,
      displayText: 'Wait time unavailable',
      rangeMins: null,
      perPersonServiceMins: null,
      sampleCount: params.sampleCount,
      modelValidated: false,
      activeServiceIncluded: false,
    };
  }

  if (
    typeof params.peopleAhead !== 'number' ||
    !Number.isFinite(params.peopleAhead) ||
    params.peopleAhead < 0 ||
    typeof params.perPersonServiceMins !== 'number' ||
    !Number.isFinite(params.perPersonServiceMins) ||
    params.perPersonServiceMins <= 0
  ) {
    return {
      status: 'UNAVAILABLE',
      source: null,
      sourceLabel: null,
      displayText: 'Wait time unavailable',
      rangeMins: null,
      perPersonServiceMins: null,
      sampleCount: params.sampleCount,
      modelValidated: false,
      activeServiceIncluded: false,
    };
  }

  const s = params.perPersonServiceMins;
  const hasActiveCalledTicket =
    typeof params.currentlyServingSequence === 'number' && params.currentlyServingSequence > 0;
  const active = resolveActiveServiceRemaining({
    hasActiveCalledTicket,
    perPersonServiceMins: s,
    activeServiceStartedAtMs: params.activeServiceStartedAtMs,
    historicalDurations: params.historicalDurations,
    nowMs: params.nowMs,
  });

  const source: PredictionSource = params.source ?? 'CONFIGURED';
  const sourceLabel: PredictionSourceLabel =
    source === 'ML_ASSISTED'
      ? 'ML-assisted estimate'
      : source === 'DATA_ADJUSTED'
      ? 'Data-adjusted estimate'
      : 'Configured estimate';

  const waitingPoint = params.peopleAhead * s;
  const totalPoint = waitingPoint + active.pointMins;

  if (source === 'CONFIGURED') {
    if (!hasActiveCalledTicket) {
      if (params.peopleAhead === 0) {
        const ceilMins = Math.max(1, Math.round(s));
        return {
          status: 'ESTIMATED',
          source,
          sourceLabel,
          displayText: `< ${ceilMins} min`,
          rangeMins: { min: 0, max: ceilMins, point: Math.round(s * 0.5) },
          perPersonServiceMins: s,
          sampleCount: params.sampleCount,
          modelValidated: false,
          activeServiceIncluded: false,
        };
      }
      const exactMins = Math.max(1, Math.round(waitingPoint));
      return {
        status: 'ESTIMATED',
        source,
        sourceLabel,
        displayText: `~${exactMins} min`,
        rangeMins: { min: exactMins, max: exactMins, point: exactMins },
        perPersonServiceMins: s,
        sampleCount: params.sampleCount,
        modelValidated: false,
        activeServiceIncluded: false,
      };
    }

    const minWait = Math.max(1, Math.round(waitingPoint + active.minMins));
    const maxWait = Math.max(minWait + 1, Math.ceil(waitingPoint + active.maxMins));
    return {
      status: 'ESTIMATED',
      source,
      sourceLabel,
      displayText: `~${minWait}–${maxWait} min`,
      rangeMins: { min: minWait, max: maxWait, point: Math.round(totalPoint) },
      perPersonServiceMins: s,
      sampleCount: params.sampleCount,
      modelValidated: false,
      activeServiceIncluded: true,
    };
  }

  // Tier 2 (Data-adjusted) & Tier 3 (ML-assisted): conservative non-guaranteed range
  const margin = clamp(params.marginPerPersonMins ?? s * 0.2, 0.5, s * 0.45);
  if (params.peopleAhead === 0 && !hasActiveCalledTicket) {
    const ceilMins = Math.max(1, Math.ceil(s + margin));
    return {
      status: 'ESTIMATED',
      source,
      sourceLabel,
      displayText: `< ${ceilMins} min`,
      rangeMins: { min: 0, max: ceilMins, point: Math.round(s * 0.5) },
      perPersonServiceMins: s,
      sampleCount: params.sampleCount,
      modelValidated: params.modelValidated,
      activeServiceIncluded: false,
    };
  }

  const lowPerPerson = Math.max(MIN_VALID_SERVICE_MINS, s - margin);
  const highPerPerson = Math.min(MAX_SERVICE_MINS_NORM, s + margin);
  const minWait = Math.max(1, Math.round(params.peopleAhead * lowPerPerson + active.minMins));
  const maxWait = Math.max(minWait + 1, Math.ceil(params.peopleAhead * highPerPerson + active.maxMins));

  return {
    status: 'ESTIMATED',
    source,
    sourceLabel,
    displayText: `~${minWait}–${maxWait} min`,
    rangeMins: { min: minWait, max: maxWait, point: Math.max(1, Math.round(totalPoint)) },
    perPersonServiceMins: Number(s.toFixed(2)),
    sampleCount: params.sampleCount,
    modelValidated: params.modelValidated,
    activeServiceIncluded: hasActiveCalledTicket,
  };
}


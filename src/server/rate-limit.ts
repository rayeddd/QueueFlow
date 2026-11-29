import "server-only";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { TRPCError } from "@trpc/server";

interface BucketEntry {
  timestamps: number[];
  expiresAt: number;
}

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_MAX_TRACKED_KEYS = 5_000;
const MAX_IP_HEADER_LENGTH = 45;

/**
 * Documented endpoint-specific best-effort in-memory sliding-window quotas (per process instance).
 * Limitation (AUD-12): serverless instances do not share memory across instances; a distributed
 * Redis/Upstash store remains future hardening if multi-instance strict global enforcement is needed.
 */
export const RATE_LIMIT_POLICIES = {
  aiChat: {
    namespace: "chat",
    uidLimit: 15,
    ipLimit: 20,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
  aiConversations: {
    namespace: "conversations",
    uidLimit: 30,
    ipLimit: 40,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
  // Public catalog browse + pagination: generous enough for shared university NAT / multiple tabs
  eventsList: {
    namespace: "events-list",
    ipLimit: 180,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
  // Public single-event view: generous for simultaneous QR check-ins / page refreshes behind NAT
  eventDetail: {
    namespace: "event-detail",
    ipLimit: 240,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
  // Protected mutation (supports both registered and anonymous UIDs):
  // per-UID allows retries across events; higher IP cap prevents campus/event NAT false positives.
  ticketsJoin: {
    namespace: "tickets-join",
    uidLimit: 15,
    ipLimit: 120,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
  // Debounced signup/profile handle checks: allows interactive typing while curbing enumeration.
  usernameCheck: {
    namespace: "username-check",
    uidLimit: 45,
    ipLimit: 150,
    windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  },
} as const;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
  scope?: "uid" | "ip";
}

export interface RateLimitCheckParams {
  namespace: string;
  uid?: string | null;
  clientIp?: string | null;
  nowMs?: number;
  uidLimit?: number;
  ipLimit: number;
  windowMs?: number;
}

/**
 * Validates and canonicalizes a single raw IPv4 or IPv6 literal via `node:net` `isIP()`.
 * Rejects ports, CIDR notation, comma-separated chains, whitespace-padded tokens, or arbitrary strings.
 */
export function normalizeValidIp(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IP_HEADER_LENGTH) return null;
  const family = isIP(trimmed);
  if (family === 0) return null;
  return family === 6 ? trimmed.toLowerCase() : trimmed;
}

function isVercelRuntime(): boolean {
  return process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);
}

function isExplicitTrustedRealIpProxy(): boolean {
  return process.env.TRUST_X_REAL_IP === "true";
}

/**
 * Extracts client IP strictly from platform-verified headers in trusted runtime environments:
 * - On Vercel (`VERCEL=1` or `VERCEL_ENV` set): prefers `x-vercel-forwarded-for`, falling back to
 *   Vercel-set `x-real-ip`, validating strictly via `net.isIP()`.
 * - Outside Vercel: uses `x-real-ip` ONLY when `TRUST_X_REAL_IP=true` is explicitly configured
 *   for a single overwriting reverse proxy.
 * - Never trusts `x-forwarded-for` (client-spoofable behind appending proxies) or custom headers.
 * - Returns `"unknown"` when no trustworthy, syntactically valid IP is present.
 */
export function extractClientIp(req?: Request | null): string {
  if (!req?.headers) return "unknown";

  const onVercel = isVercelRuntime();
  if (onVercel) {
    const vercelIp = normalizeValidIp(req.headers.get("x-vercel-forwarded-for"));
    if (vercelIp) return vercelIp;

    const vercelRealIp = normalizeValidIp(req.headers.get("x-real-ip"));
    if (vercelRealIp) return vercelRealIp;

    return "unknown";
  }

  if (isExplicitTrustedRealIpProxy()) {
    const proxyRealIp = normalizeValidIp(req.headers.get("x-real-ip"));
    if (proxyRealIp) return proxyRealIp;
  }

  return "unknown";
}

export function createRateLimiter(options?: { maxTrackedKeys?: number }) {
  const maxTrackedKeys = Math.max(1, options?.maxTrackedKeys ?? DEFAULT_MAX_TRACKED_KEYS);
  const buckets = new Map<string, BucketEntry>();

  function sweepStale(nowMs: number): number {
    let removed = 0;
    for (const [key, entry] of buckets) {
      if (entry.expiresAt <= nowMs) {
        buckets.delete(key);
        removed++;
      }
    }
    return removed;
  }

  function ensureCapacity(key: string, nowMs: number): void {
    if (buckets.has(key) || buckets.size < maxTrackedKeys) {
      return;
    }
    sweepStale(nowMs);
    while (buckets.size >= maxTrackedKeys) {
      const oldestKey = buckets.keys().next().value;
      if (!oldestKey) break;
      buckets.delete(oldestKey);
    }
  }

  function evaluateBucket(key: string, limit: number, windowMs: number, nowMs: number) {
    const cutoff = nowMs - windowMs;
    const entry = buckets.get(key);
    const active = entry ? entry.timestamps.filter((t) => t > cutoff) : [];

    if (active.length >= limit) {
      const oldestActive = active[0] ?? nowMs;
      const retryMs = Math.max(1_000, windowMs - (nowMs - oldestActive));
      ensureCapacity(key, nowMs);
      // Refresh LRU position while keeping compacted active window
      buckets.delete(key);
      buckets.set(key, { timestamps: active, expiresAt: oldestActive + windowMs });
      return {
        allowed: false as const,
        active,
        retryAfterSeconds: Math.ceil(retryMs / 1_000),
        remaining: 0,
      };
    }

    return {
      allowed: true as const,
      active,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - active.length - 1),
    };
  }

  function commitBucket(key: string, active: number[], windowMs: number, nowMs: number): void {
    ensureCapacity(key, nowMs);
    const next = [...active, nowMs];
    buckets.delete(key);
    buckets.set(key, {
      timestamps: next,
      expiresAt: (next[next.length - 1] ?? nowMs) + windowMs,
    });
  }

  function check(params: RateLimitCheckParams): RateLimitResult {
    const nowMs = params.nowMs ?? Date.now();
    const windowMs = params.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
    const resolvedIp = normalizeValidIp(params.clientIp) ?? "unknown";
    const ns = params.namespace;

    const hasUidLimit = Boolean(params.uid && typeof params.uidLimit === "number");
    const uidKey = hasUidLimit ? `${ns}:uid:${params.uid}` : null;
    const uidEval =
      uidKey && params.uidLimit !== undefined
        ? evaluateBucket(uidKey, params.uidLimit, windowMs, nowMs)
        : null;

    // Enforce IP bucket whenever a validated IP exists, or on unauthenticated calls when IP is unknown
    // (fail-closed protection for public routes). Skip shared `ip:unknown` when UID-limited so unrelated
    // authenticated users behind headerless proxies cannot starve each other.
    const shouldEnforceIp = resolvedIp !== "unknown" || !hasUidLimit;
    const ipKey = `${ns}:ip:${resolvedIp}`;
    const ipEval = shouldEnforceIp
      ? evaluateBucket(ipKey, params.ipLimit, windowMs, nowMs)
      : null;

    // Evaluate both scopes before committing so a throttled UID cannot burn shared NAT IP quota.
    if (uidEval && !uidEval.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: uidEval.retryAfterSeconds,
        remaining: 0,
        scope: "uid",
      };
    }

    if (ipEval && !ipEval.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: ipEval.retryAfterSeconds,
        remaining: 0,
        scope: "ip",
      };
    }

    if (ipEval) {
      commitBucket(ipKey, ipEval.active, windowMs, nowMs);
    }
    if (uidKey && uidEval) {
      commitBucket(uidKey, uidEval.active, windowMs, nowMs);
      return {
        allowed: true,
        retryAfterSeconds: 0,
        remaining: ipEval ? Math.min(ipEval.remaining, uidEval.remaining) : uidEval.remaining,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: ipEval ? ipEval.remaining : 0,
    };
  }

  function reset(namespace?: string): void {
    if (!namespace) {
      buckets.clear();
      return;
    }
    const prefix = `${namespace}:`;
    for (const key of buckets.keys()) {
      if (key.startsWith(prefix)) {
        buckets.delete(key);
      }
    }
  }

  function size(): number {
    return buckets.size;
  }

  return { check, reset, sweepStale, size };
}

export const sharedRateLimiter = createRateLimiter();

export function _resetAllRateLimitsForTesting(namespace?: string): void {
  sharedRateLimiter.reset(namespace);
}

/**
 * Checks the shared rate limiter and throws a tRPC TOO_MANY_REQUESTS error when exceeded.
 */
export function enforceTrpcRateLimit(params: RateLimitCheckParams & { message?: string }): RateLimitResult {
  const result = sharedRateLimiter.check(params);
  if (!result.allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message:
        params.message ??
        `Too many requests. Please wait ${result.retryAfterSeconds}s and try again.`,
    });
  }
  return result;
}

/**
 * Checks the shared rate limiter for a REST Route Handler and returns a HTTP 429 NextResponse if blocked.
 */
export function checkRestRateLimit(
  req: Request,
  corsHeaders: Record<string, string>,
  policy: { namespace: string; ipLimit: number; uidLimit?: number; windowMs?: number; uid?: string | null }
): NextResponse | null {
  const rate = sharedRateLimiter.check({
    namespace: policy.namespace,
    uid: policy.uid ?? null,
    clientIp: extractClientIp(req),
    ipLimit: policy.ipLimit,
    uidLimit: policy.uidLimit,
    windowMs: policy.windowMs,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  return null;
}

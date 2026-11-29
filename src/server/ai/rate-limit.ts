import "server-only";
import {
  RATE_LIMIT_POLICIES,
  extractClientIp,
  sharedRateLimiter,
  type RateLimitResult,
} from "@/server/rate-limit";

export { extractClientIp, type RateLimitResult };

export function _resetAiRateLimitsForTesting(): void {
  sharedRateLimiter.reset(RATE_LIMIT_POLICIES.aiChat.namespace);
  sharedRateLimiter.reset(RATE_LIMIT_POLICIES.aiConversations.namespace);
}

/**
 * Enforces fixed/sliding-window rate limits keyed by verified Firebase UID (when authenticated)
 * and client IP address. Note: in-memory state resets across cold serverless starts (AUD-12).
 */
export function checkAiRateLimit(params: {
  uid: string | null;
  clientIp: string;
  namespace?: string;
  nowMs?: number;
  uidLimit?: number;
  ipLimit?: number;
  windowMs?: number;
}): RateLimitResult {
  const ns = params.namespace ?? RATE_LIMIT_POLICIES.aiChat.namespace;
  return sharedRateLimiter.check({
    namespace: ns,
    uid: params.uid,
    clientIp: params.clientIp,
    nowMs: params.nowMs,
    uidLimit: params.uidLimit ?? RATE_LIMIT_POLICIES.aiChat.uidLimit,
    ipLimit: params.ipLimit ?? RATE_LIMIT_POLICIES.aiChat.ipLimit,
    windowMs: params.windowMs ?? RATE_LIMIT_POLICIES.aiChat.windowMs,
  });
}

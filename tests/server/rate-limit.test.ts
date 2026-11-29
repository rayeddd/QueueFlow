import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  createRateLimiter,
  extractClientIp,
  normalizeValidIp,
  RATE_LIMIT_POLICIES,
  sharedRateLimiter,
  _resetAllRateLimitsForTesting,
} from "@/server/rate-limit";
import { checkAiRateLimit, _resetAiRateLimitsForTesting } from "@/server/ai/rate-limit";
import { appRouter } from "@/server/trpc/router";

describe("Shared Best-Effort Rate Limiter & Trusted IP Hardening (R4-B / R4-B.1)", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    _resetAllRateLimitsForTesting();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("R4-B.1: Trusted Client IP extraction & strict IP validation", () => {
    it("validates strict IPv4 and IPv6 literals and rejects malformed/spoofed strings", () => {
      expect(normalizeValidIp("203.0.113.10")).toBe("203.0.113.10");
      expect(normalizeValidIp(" 2001:DB8::1 ")).toBe("2001:db8::1");
      expect(normalizeValidIp("::1")).toBe("::1");
      expect(normalizeValidIp("203.0.113.10:8080")).toBeNull();
      expect(normalizeValidIp("[2001:db8::1]:443")).toBeNull();
      expect(normalizeValidIp("203.0.113.10, 10.0.0.1")).toBeNull();
      expect(normalizeValidIp("not-an-ip")).toBeNull();
      expect(normalizeValidIp("999.999.999.999")).toBeNull();
      expect(normalizeValidIp("")).toBeNull();
      expect(normalizeValidIp(null)).toBeNull();
    });

    it("prefers validated x-vercel-forwarded-for on Vercel over conflicting x-forwarded-for", () => {
      vi.stubEnv("VERCEL", "1");

      const req = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.44",
          "x-real-ip": "198.51.100.45",
          "x-forwarded-for": "203.0.113.10, 10.0.0.1",
        },
      });
      expect(extractClientIp(req)).toBe("198.51.100.44");

      const ipv6Req = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "2001:0DB8:85A3::8A2E:0370:7334",
          "x-forwarded-for": "203.0.113.99",
        },
      });
      expect(extractClientIp(ipv6Req)).toBe("2001:0db8:85a3::8a2e:0370:7334");
    });

    it("falls back cleanly from invalid x-vercel-forwarded-for to valid x-real-ip or 'unknown' on Vercel", () => {
      vi.stubEnv("VERCEL", "1");

      const badVercelWithValidRealIp = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "spoofed-value, 1.2.3.4",
          "x-real-ip": "198.51.100.88",
          "x-forwarded-for": "203.0.113.7",
        },
      });
      expect(extractClientIp(badVercelWithValidRealIp)).toBe("198.51.100.88");

      const allBadOnVercel = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "invalid-ip",
          "x-real-ip": "198.51.100.88:9000",
          "x-forwarded-for": "203.0.113.7",
        },
      });
      expect(extractClientIp(allBadOnVercel)).toBe("unknown");
    });

    it("returns 'unknown' in standalone/non-Vercel mode even when forwarding headers are injected", () => {
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("TRUST_X_REAL_IP", "");

      const injectedReq = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.44",
          "x-real-ip": "198.51.100.99",
          "x-forwarded-for": "203.0.113.10, 10.0.0.1",
          "x-client-ip": "1.2.3.4",
          "true-client-ip": "5.6.7.8",
        },
      });
      expect(extractClientIp(injectedReq)).toBe("unknown");
      expect(extractClientIp(null)).toBe("unknown");
    });

    it("trusts x-real-ip outside Vercel only when TRUST_X_REAL_IP=true and ignores x-vercel-forwarded-for and x-forwarded-for", () => {
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("TRUST_X_REAL_IP", "true");

      // Should ignore injected x-vercel-forwarded-for & x-forwarded-for, using validated x-real-ip only
      const proxyReq = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-vercel-forwarded-for": "198.51.100.1",
          "x-forwarded-for": "203.0.113.50, 10.0.0.1",
          "x-real-ip": "198.51.100.99",
        },
      });
      expect(extractClientIp(proxyReq)).toBe("198.51.100.99");

      // Malformed x-real-ip never falls back to x-forwarded-for
      const malformedRealIp = new Request("https://queueflow.example/api/v1/events", {
        headers: {
          "x-real-ip": "not-an-ip",
          "x-forwarded-for": "203.0.113.50",
        },
      });
      expect(extractClientIp(malformedRealIp)).toBe("unknown");
    });

    it("never creates distinct buckets from arbitrary non-IP strings passed to limiter", () => {
      const limiter = createRateLimiter();
      const t0 = 1_700_000_000_000;

      // Both calls pass different garbage non-IP strings without UID; both normalize into single `ip:unknown`
      expect(
        limiter.check({ namespace: "ns", clientIp: "forged-1", ipLimit: 1, nowMs: t0 }).allowed
      ).toBe(true);
      expect(
        limiter.check({ namespace: "ns", clientIp: "forged-2", ipLimit: 1, nowMs: t0 + 1 }).allowed
      ).toBe(false);
      expect(limiter.size()).toBe(1);
    });

    it("enforces fail-closed unknown-IP quota for unauthenticated callers while keeping unknown-IP UIDs independent", () => {
      const limiter = createRateLimiter();
      const t0 = 1_700_000_000_000;

      // Unauthenticated (uid: null) with unknown IP shares fail-closed `ip:unknown` bucket
      expect(limiter.check({ namespace: "events-list", uid: null, clientIp: "unknown", ipLimit: 2, nowMs: t0 }).allowed).toBe(true);
      expect(limiter.check({ namespace: "events-list", uid: null, clientIp: "unknown", ipLimit: 2, nowMs: t0 + 1 }).allowed).toBe(true);
      const unauthBlocked = limiter.check({ namespace: "events-list", uid: null, clientIp: "unknown", ipLimit: 2, nowMs: t0 + 2 });
      expect(unauthBlocked.allowed).toBe(false);
      expect(unauthBlocked.scope).toBe("ip");

      // Authenticated UIDs with unknown IP track per-UID quotas independently (cannot starve peers via ip:unknown)
      for (let i = 0; i < 3; i++) {
        const resA = limiter.check({
          namespace: "tickets-join",
          uid: `peer-${i}`,
          clientIp: "unknown",
          uidLimit: 1,
          ipLimit: 2, // Lower than 3 peers to prove `ip:unknown` is NOT shared across UIDs
          nowMs: t0 + i,
        });
        expect(resA.allowed).toBe(true);
      }

      // Same UID still obeys its UID limit cleanly when IP is unknown
      const blockedPeer0 = limiter.check({
        namespace: "tickets-join",
        uid: "peer-0",
        clientIp: "unknown",
        uidLimit: 1,
        ipLimit: 2,
        nowMs: t0 + 10,
      });
      expect(blockedPeer0.allowed).toBe(false);
      expect(blockedPeer0.scope).toBe("uid");
    });
  });

  it("isolates quotas by endpoint namespace", () => {
    const limiter = createRateLimiter();
    const t0 = 1_700_000_000_000;

    expect(
      limiter.check({ namespace: "events-list", clientIp: "203.0.113.1", ipLimit: 1, nowMs: t0 }).allowed
    ).toBe(true);
    expect(
      limiter.check({ namespace: "events-list", clientIp: "203.0.113.1", ipLimit: 1, nowMs: t0 + 100 }).allowed
    ).toBe(false);

    expect(
      limiter.check({ namespace: "event-detail", clientIp: "203.0.113.1", ipLimit: 1, nowMs: t0 + 100 }).allowed
    ).toBe(true);
  });

  it("expires timestamps cleanly with deterministic window progression and evicts stale/bounded keys", () => {
    const limiter = createRateLimiter({ maxTrackedKeys: 3 });
    const t0 = 1_700_000_000_000;

    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.1", ipLimit: 1, windowMs: 1_000, nowMs: t0 }).allowed).toBe(true);
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.2", ipLimit: 1, windowMs: 1_000, nowMs: t0 + 10 }).allowed).toBe(true);
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.3", ipLimit: 1, windowMs: 1_000, nowMs: t0 + 20 }).allowed).toBe(true);
    expect(limiter.size()).toBe(3);

    // At t0 + 1_001 only .1 has expired
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.4", ipLimit: 1, windowMs: 1_000, nowMs: t0 + 1_001 }).allowed).toBe(true);
    expect(limiter.size()).toBe(3);

    // Past t0 + 2_001 all prior keys are expired; adding .5 sweeps stale entries leaving size = 1
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.5", ipLimit: 1, windowMs: 1_000, nowMs: t0 + 2_002 }).allowed).toBe(true);
    expect(limiter.size()).toBe(1);

    // Prior expired .1 can make requests again cleanly
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.1", ipLimit: 1, windowMs: 1_000, nowMs: t0 + 2_003 }).allowed).toBe(true);

    // Bounded capacity still caps live active keys at maxTrackedKeys (3)
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.10", ipLimit: 2, windowMs: 60_000, nowMs: t0 + 2_100 }).allowed).toBe(true);
    expect(limiter.check({ namespace: "ns", clientIp: "198.51.100.11", ipLimit: 2, windowMs: 60_000, nowMs: t0 + 2_100 }).allowed).toBe(true);
    expect(limiter.size()).toBe(3);
  });

  it("prevents throttled UIDs from draining shared NAT IP quota for peer users", () => {
    const limiter = createRateLimiter();
    const t0 = 1_700_000_000_000;
    const natIp = "198.51.100.77";

    expect(limiter.check({ namespace: "tickets-join", uid: "uid-a", clientIp: natIp, uidLimit: 2, ipLimit: 3, nowMs: t0 }).allowed).toBe(true);
    expect(limiter.check({ namespace: "tickets-join", uid: "uid-a", clientIp: natIp, uidLimit: 2, ipLimit: 3, nowMs: t0 + 1 }).allowed).toBe(true);

    for (let i = 0; i < 5; i++) {
      const blocked = limiter.check({ namespace: "tickets-join", uid: "uid-a", clientIp: natIp, uidLimit: 2, ipLimit: 3, nowMs: t0 + 2 + i });
      expect(blocked.allowed).toBe(false);
      expect(blocked.scope).toBe("uid");
    }

    const peerRes = limiter.check({ namespace: "tickets-join", uid: "uid-b", clientIp: natIp, uidLimit: 2, ipLimit: 3, nowMs: t0 + 10 });
    expect(peerRes.allowed).toBe(true);

    const peerC = limiter.check({ namespace: "tickets-join", uid: "uid-c", clientIp: natIp, uidLimit: 2, ipLimit: 3, nowMs: t0 + 11 });
    expect(peerC.allowed).toBe(false);
    expect(peerC.scope).toBe("ip");
  });

  it("maintains accurate counters under concurrent single-process requests", async () => {
    const limiter = createRateLimiter();
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        Promise.resolve().then(() =>
          limiter.check({
            namespace: "concurrent",
            uid: "uid-concurrent",
            clientIp: "203.0.113.5",
            uidLimit: 5,
            ipLimit: 100,
            nowMs: 1_700_000_000_000,
          })
        )
      )
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.filter((r) => !r.allowed)).toHaveLength(15);
  });

  it("preserves AI chat & conversations rate limits and namespace-scoped reset", () => {
    const ip = "203.0.113.88";
    sharedRateLimiter.check({
      ...RATE_LIMIT_POLICIES.ticketsJoin,
      uid: "uid-keep",
      clientIp: ip,
    });
    expect(sharedRateLimiter.size()).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < RATE_LIMIT_POLICIES.aiChat.uidLimit; i++) {
      expect(checkAiRateLimit({ uid: "uid-ai", clientIp: ip, nowMs: 1_700_000_000_000 + i }).allowed).toBe(true);
    }
    const aiBlocked = checkAiRateLimit({ uid: "uid-ai", clientIp: ip, nowMs: 1_700_000_000_100 });
    expect(aiBlocked.allowed).toBe(false);
    expect(aiBlocked.retryAfterSeconds).toBeGreaterThan(0);

    _resetAiRateLimitsForTesting();
    expect(checkAiRateLimit({ uid: "uid-ai", clientIp: ip, nowMs: 1_700_000_000_200 }).allowed).toBe(true);
  });

  it("removes test-only protectedCheck and hostCheck from production appRouter", async () => {
    const procedures = appRouter._def.procedures as Record<string, unknown>;
    expect("healthCheck" in procedures).toBe(true);
    expect("protectedCheck" in procedures).toBe(false);
    expect("hostCheck" in procedures).toBe(false);

    const caller = appRouter.createCaller({
      user: null,
      req: new Request("http://localhost"),
    });
    expect(await caller.healthCheck()).toEqual({ status: "ok" });
  });
});

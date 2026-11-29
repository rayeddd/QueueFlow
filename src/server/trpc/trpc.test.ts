import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { router, publicProcedure, protectedProcedure, hostProcedure } from "./trpc";
import { appRouter } from "./router";
import { TRPCError } from "@trpc/server";
import { authorizeEventHost, AuthorizationError } from "@/server/auth/authorize-host";
import { GET } from "@/app/api/trpc/[trpc]/route";

const testRouter = router({
  healthCheck: publicProcedure.query(() => {
    return { status: "ok" };
  }),
  protectedCheck: protectedProcedure.query(({ ctx }) => {
    return { uid: ctx.user.uid };
  }),
  hostCheck: hostProcedure
    .input(z.object({ eventId: z.string() }))
    .query(({ ctx, input }) => {
      return { status: "authorized", eventId: input.eventId, uid: ctx.user.uid };
    }),
});

test("tRPC Router Foundation", async (t) => {
  await t.test("Production appRouter removes test-only protectedCheck and hostCheck procedures", async () => {
    const procedures = appRouter._def.procedures as Record<string, unknown>;
    assert.equal("healthCheck" in procedures, true);
    assert.equal("protectedCheck" in procedures, false);
    assert.equal("hostCheck" in procedures, false);

    const caller = appRouter.createCaller({ user: null, req: new Request("http://localhost") });
    const result = await caller.healthCheck();
    assert.deepEqual(result, { status: "ok" });
  });

  await t.test("Public procedure accepts unauthenticated caller", async () => {
    const caller = testRouter.createCaller({ user: null, req: new Request("http://localhost") });
    const result = await caller.healthCheck();
    assert.deepEqual(result, { status: "ok" });
  });

  await t.test("Protected procedure rejects unauthenticated caller", async () => {
    const caller = testRouter.createCaller({ user: null, req: new Request("http://localhost") });
    await assert.rejects(
      caller.protectedCheck(),
      (err: unknown) => err instanceof TRPCError && err.code === "UNAUTHORIZED"
    );
  });

  await t.test("Protected procedure accepts authenticated caller", async () => {
    const caller = testRouter.createCaller({
      user: { uid: "user123" },
      req: new Request("http://localhost")
    });
    const result = await caller.protectedCheck();
    assert.deepEqual(result, { uid: "user123" });
  });

  await t.test("Host procedure rejects requests missing eventId input", async () => {
    const caller = testRouter.createCaller({
      user: { uid: "user123" },
      req: new Request("http://localhost")
    });

    // We intentionally pass a malformed input object to test input-level middleware parsing
    await assert.rejects(
      caller.hostCheck({} as unknown as { eventId: string }),
      (err: unknown) => err instanceof TRPCError && err.code === "BAD_REQUEST"
    );
  });

  await t.test("Host procedure rejects when authorizeEventHost throws AuthorizationError", async () => {
    // Simulates mismatched UID or nonexistent event
    const mockAuth = mock.fn(() => Promise.reject(new AuthorizationError("Unauthorized access to event.")));
    const caller = testRouter.createCaller({
      user: { uid: "user123" },
      req: new Request("http://localhost"),
      _authorizeEventHost: mockAuth as unknown as typeof authorizeEventHost
    });

    await assert.rejects(
      caller.hostCheck({ eventId: "event123" }),
      (err: unknown) => err instanceof TRPCError && err.code === "FORBIDDEN"
    );
  });

  await t.test("Host procedure rejects internal errors with INTERNAL_SERVER_ERROR", async () => {
    // Simulates an unexpected database failure
    const mockAuth = mock.fn(() => Promise.reject(new Error("Database offline")));
    const caller = testRouter.createCaller({
      user: { uid: "user123" },
      req: new Request("http://localhost"),
      _authorizeEventHost: mockAuth as unknown as typeof authorizeEventHost
    });

    await assert.rejects(
      caller.hostCheck({ eventId: "event123" }),
      (err: unknown) => err instanceof TRPCError && err.code === "INTERNAL_SERVER_ERROR"
    );
  });

  await t.test("Host procedure accepts when authorizeEventHost succeeds", async () => {
    // Simulates valid host authorization
    const mockAuth = mock.fn(() => Promise.resolve());
    const caller = testRouter.createCaller({
      user: { uid: "user123" },
      req: new Request("http://localhost"),
      _authorizeEventHost: mockAuth as unknown as typeof authorizeEventHost
    });

    const result = await caller.hostCheck({ eventId: "event123" });
    assert.deepEqual(result, { status: "authorized", eventId: "event123", uid: "user123" });
  });

  await t.test("HTTP integration test: Route handler exposes GET", { skip: true }, async () => {
    // We mock the request hitting the real Next.js fetchRequestHandler adapter
    const req = new Request("http://localhost/api/trpc/healthCheck");
    const response = await GET(req);

    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data, { result: { data: { status: "ok" } } });
  });
});

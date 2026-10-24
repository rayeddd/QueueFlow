import "server-only";
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { TRPCContext } from "./context";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";
import { authorizeEventHost, AuthorizationError } from "@/server/auth/authorize-host";

const t = initTRPC.context<TRPCContext>().create();

export const router = t.router;
export const publicProcedure = t.procedure;

/**
 * Middleware ensuring the request is authenticated.
 */
const isAuthed = t.middleware(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  return next({
    ctx: {
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(isAuthed);

/**
 * Helper to check email verification inside procedures or mutations.
 */
export function requireVerifiedEmail(user: AuthenticatedUser | null): void {
  if (!user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  if (user.isAnonymous) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Guest sessions cannot perform this action." });
  }
  if (!user.emailVerified) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Email verification required. Please verify your email before proceeding.",
    });
  }
}

/**
 * Middleware ensuring the authenticated user is non-anonymous and has a verified email.
 */
const isEmailVerified = t.middleware(({ ctx, next }) => {
  requireVerifiedEmail(ctx.user);
  return next({
    ctx: {
      user: ctx.user!,
    },
  });
});

export const verifiedProcedure = protectedProcedure.use(isEmailVerified);

/**
 * Middleware ensuring the authenticated user is the host of the event.
 * Expects the procedure input to contain an `eventId` string.
 */
const isEventHostMiddleware = t.middleware(async ({ ctx, getRawInput, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }

  const rawInput = await getRawInput();
  // Extract `eventId` safely from raw input
  const parsedInput = z.object({ eventId: z.string() }).safeParse(rawInput);
  if (!parsedInput.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Procedure requires a valid 'eventId' string in the input."
    });
  }

  const authorizeFn = ctx._authorizeEventHost ?? authorizeEventHost;

  try {
    await authorizeFn(parsedInput.data.eventId, ctx.user.uid);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      // Map authorization denials safely to a FORBIDDEN code without leaking internals
      throw new TRPCError({ code: "FORBIDDEN", message: error.message });
    }
    // Fail closed on unexpected backend issues
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "An internal authorization error occurred." });
  }

  return next({
    ctx: {
      user: ctx.user,
    },
  });
});

export const hostProcedure = protectedProcedure.use(isEventHostMiddleware);

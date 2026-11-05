import "server-only";
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { TRPCContext } from "./context";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";
import { authorizeEventHost, AuthorizationError } from "@/server/auth/authorize-host";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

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
 * Helper to check registered (non-anonymous) account status (REQ-02 / DEC-03).
 * Ordinary comments require a registered user, but do not require email verification or phone OTP.
 */
export function requireRegisteredUser(user: AuthenticatedUser | null): void {
  if (!user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  if (user.isAnonymous) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "A registered QueueFlow account is required to post comments.",
    });
  }
}

/**
 * Middleware ensuring the authenticated user is non-anonymous (registered account).
 */
const isRegisteredUser = t.middleware(({ ctx, next }) => {
  requireRegisteredUser(ctx.user);
  return next({
    ctx: {
      user: ctx.user!,
    },
  });
});

export const registeredProcedure = protectedProcedure.use(isRegisteredUser);

/**
 * Helper to check phone verification inside procedures or mutations.
 */
export function requireVerifiedPhone(user: AuthenticatedUser | null): void {
  if (!user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  if (user.isAnonymous) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Guest sessions cannot perform this action." });
  }
  if (!user.phoneNumber || user.phoneNumber.trim().length === 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
    });
  }
}

/**
 * Helper to check both email and phone verification for host onboarding/creation (REQ-05 / DEC-10).
 */
export function requireVerifiedHost(user: AuthenticatedUser | null): void {
  requireVerifiedEmail(user);
  requireVerifiedPhone(user);
}

/**
 * Middleware ensuring the authenticated user has both a verified email and a verified phone number.
 * For host event creation, this authoritatively checks the current Firebase Admin Auth user record
 * using `adminAuth.getUser(ctx.user.uid)` to prevent stale token bypass (SEC-01).
 */
const isVerifiedHost = t.middleware(async ({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  if (ctx.user.isAnonymous) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Guest sessions cannot perform this action." });
  }

  // Authoritatively query Firebase Admin Auth to prevent stale token bypass
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let authRecord: any;
  try {
    if (ctx._getAuthUserRecord) {
      authRecord = await ctx._getAuthUserRecord(ctx.user.uid);
    } else {
      const { adminAuth } = getFirebaseAdmin();
      authRecord = await adminAuth.getUser(ctx.user.uid);
    }
  } catch (err: unknown) {
    console.error("Authoritative host verification lookup failed:", err);
    // Fail closed on unexpected Admin SDK lookup errors without leaking sensitive backend details
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "An internal authorization error occurred while verifying host status.",
    });
  }

  // Reject anonymous accounts according to the authoritative record
  if (
    !authRecord ||
    (Array.isArray(authRecord.providerData) &&
      authRecord.providerData.length === 0 &&
      !authRecord.email &&
      !authRecord.phoneNumber)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Guest sessions cannot perform this action.",
    });
  }

  // Require email verification from authoritative record
  if (!authRecord.emailVerified) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Email verification required. Please verify your email before proceeding.",
    });
  }

  // Require phone number from authoritative record
  if (!authRecord.phoneNumber || authRecord.phoneNumber.trim().length === 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Phone verification required. Please verify your phone number via SMS OTP before proceeding.",
    });
  }

  return next({
    ctx: {
      user: ctx.user,
    },
  });
});

export const verifiedHostProcedure = protectedProcedure.use(isVerifiedHost);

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

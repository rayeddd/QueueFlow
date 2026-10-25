import "server-only";
import { authenticateRequest } from "@/server/auth/authenticate-request";
import type { AuthenticatedUser } from "@/server/auth/verify-id-token";

import type { authorizeEventHost } from "@/server/auth/authorize-host";

export interface TRPCContext {
  user: AuthenticatedUser | null;
  req: Request;
  _authorizeEventHost?: typeof authorizeEventHost;
  _getAuthUserRecord?: (uid: string) => Promise<{
    emailVerified?: boolean;
    phoneNumber?: string | null;
    isAnonymous?: boolean;
    providerData?: unknown[];
    email?: string;
  }>;
}

/**
 * Creates the tRPC context for each incoming request.
 * Derives the authenticated user strictly through the HTTP Bearer token.
 */
export async function createContext(req: Request): Promise<TRPCContext> {
  let user: AuthenticatedUser | null = null;
  try {
    user = await authenticateRequest(req);
  } catch {
    // We swallow authentication errors at the context level so that public
    // procedures remain accessible without tokens. Protected procedures will
    // enforce that `ctx.user` is not null.
  }

  return { user, req };
}

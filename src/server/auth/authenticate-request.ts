import "server-only";
import { verifyIdToken, AuthenticatedUser } from "./verify-id-token";

export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthenticationError";
  }
}

/**
 * Extracts and verifies a Bearer token from a standard Web API Request.
 *
 * @param request - The incoming HTTP Request
 * @param _verifyFn - Optional dependency injection for testing token verification
 * @returns The authenticated user's identity details
 * @throws AuthenticationError if the token is missing, malformed, empty, or invalid
 */
export async function authenticateRequest(
  request: Request,
  _verifyFn: (token: string) => Promise<AuthenticatedUser> = verifyIdToken
): Promise<AuthenticatedUser> {
  const authHeader = request.headers.get("authorization");

  if (!authHeader) {
    throw new AuthenticationError("Missing Authorization header.");
  }

  const parts = authHeader.split(" ");

  if (parts.length !== 2 || parts[0] !== "Bearer") {
    throw new AuthenticationError("Malformed Authorization header. Expected 'Bearer <token>'.");
  }

  const token = parts[1];

  if (!token) {
    throw new AuthenticationError("Empty Bearer token.");
  }

  try {
    return await _verifyFn(token);
  } catch (error) {
    // _verifyFn safely swallows raw Firebase errors, we just rewrap its safe error
    throw new AuthenticationError(error instanceof Error ? error.message : "Authentication failed.");
  }
}

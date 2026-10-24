import "server-only";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  phoneNumber?: string;
  isAnonymous?: boolean;
  emailVerified?: boolean;
  // Note: We deliberately do not trust client-supplied event-scoped permissions or roles.
  // Those will be checked directly against Firestore using the uid.
}

/**
 * Verifies a Firebase ID token using the Firebase Admin SDK.
 *
 * @param idToken - The JWT token provided by the client
 * @returns The authenticated user's identity details
 * @throws Error if the token is missing, malformed, invalid, or expired
 */
export async function verifyIdToken(idToken: string): Promise<AuthenticatedUser> {
  if (!idToken || typeof idToken !== "string") {
    throw new Error("Missing or invalid ID token format.");
  }

  const { adminAuth } = getFirebaseAdmin();

  try {
    const decodedToken = await adminAuth.verifyIdToken(idToken);

    return {
      uid: decodedToken.uid,
      email: decodedToken.email,
      phoneNumber: decodedToken.phone_number,
      isAnonymous: decodedToken.firebase?.sign_in_provider === "anonymous",
      emailVerified: Boolean(decodedToken.email_verified),
    };
  } catch (error) {
    // Safely swallow the raw Firebase error to avoid leaking details, but log it internally
    console.error("Token verification failed. Token might be expired or malformed.", error instanceof Error ? error.message : "Unknown error");
    throw new Error("Invalid or expired ID token.");
  }
}

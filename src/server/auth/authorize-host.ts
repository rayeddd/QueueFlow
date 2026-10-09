import "server-only";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import type { Firestore } from "firebase-admin/firestore";

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/**
 * Validates that the securely authenticated user is the host of the specified event.
 *
 * @param eventId - The ID of the event to check
 * @param uid - The securely authenticated user's UID
 * @param _firestore - Optional dependency injection for testing
 * @throws AuthorizationError if the event doesn't exist, user is not host, or an error occurs
 */
export async function authorizeEventHost(
  eventId: string,
  uid: string,
  _firestore?: Firestore
): Promise<void> {
  if (!eventId || typeof eventId !== "string" || eventId.trim() === "") {
    throw new AuthorizationError("Invalid event ID.");
  }

  if (!uid || typeof uid !== "string" || uid.trim() === "") {
    throw new AuthorizationError("Invalid user ID.");
  }

  const firestore = _firestore ?? getFirebaseAdmin().adminFirestore;

  try {
    const eventDoc = await firestore.collection("events").doc(eventId).get();

    if (!eventDoc.exists) {
      throw new AuthorizationError("Unauthorized access to event.");
    }

    const data = eventDoc.data();
    if (data?.hostUserId !== uid) {
      throw new AuthorizationError("Unauthorized access to event.");
    }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      throw error;
    }
    
    // Safely trap and log internal Firebase errors, failing closed
    console.error("Authorization check failed:", error instanceof Error ? error.message : "Unknown error");
    throw new AuthorizationError("An error occurred during authorization.");
  }
}

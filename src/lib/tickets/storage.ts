/**
 * Client-side active ticket navigation pointer (Task 7.6A).
 *
 * CRITICAL SECURITY INVARIANT:
 * This local storage is strictly a client-side navigation/UX hint.
 * It is NEVER an authorization mechanism.
 * The server and Firestore security rules remain strictly authoritative for
 * all ticket reads and mutations.
 */

export interface ActiveTicketPointer {
  eventId: string;
  ticketId: string;
  displayToken?: string;
  savedAt: number;
}

const STORAGE_KEY_PREFIX = "queueflow_active_ticket_";

export function saveActiveTicketPointer(eventId: string, ticketId: string, displayToken?: string): void {
  if (typeof window === "undefined") return;
  try {
    const pointer: ActiveTicketPointer = {
      eventId,
      ticketId,
      displayToken,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${eventId}`, JSON.stringify(pointer));
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function getActiveTicketPointer(eventId: string): ActiveTicketPointer | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${eventId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ticketId === "string" && parsed.eventId === eventId) {
      return parsed as ActiveTicketPointer;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearActiveTicketPointer(eventId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${STORAGE_KEY_PREFIX}${eventId}`);
  } catch {
    // Ignore
  }
}

/**
 * Returns the most recently saved active ticket pointer across any event,
 * or null if no active pointers exist in localStorage.
 */
export function getLatestActiveTicketPointer(): ActiveTicketPointer | null {
  if (typeof window === "undefined") return null;
  try {
    let latest: ActiveTicketPointer | null = null;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(STORAGE_KEY_PREFIX)) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (
              parsed &&
              typeof parsed.ticketId === "string" &&
              typeof parsed.eventId === "string" &&
              typeof parsed.savedAt === "number"
            ) {
              if (!latest || parsed.savedAt > latest.savedAt) {
                latest = parsed as ActiveTicketPointer;
              }
            }
          } catch {
            // Ignore malformed individual items
          }
        }
      }
    }
    return latest;
  } catch {
    return null;
  }
}

/**
 * Returns all active ticket pointers stored in localStorage across events,
 * sorted by savedAt descending (most recent first).
 *
 * NOTE: Strictly a client-side navigation hint. Never used as an authorization mechanism.
 */
export function getAllActiveTicketPointers(): ActiveTicketPointer[] {
  if (typeof window === "undefined") return [];
  try {
    const list: ActiveTicketPointer[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(STORAGE_KEY_PREFIX)) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (
              parsed &&
              typeof parsed.ticketId === "string" &&
              typeof parsed.eventId === "string" &&
              typeof parsed.savedAt === "number"
            ) {
              list.push(parsed as ActiveTicketPointer);
            }
          } catch {
            // Ignore malformed individual items
          }
        }
      }
    }
    return list.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

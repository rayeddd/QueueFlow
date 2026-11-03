import { z } from "zod";

/**
 * List of reserved system usernames that cannot be claimed by regular users.
 */
export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "queueflow",
  "root",
  "system",
  "api",
  "auth",
  "login",
  "register",
  "signup",
  "host",
  "events",
  "event",
  "profile",
  "support",
  "help",
  "terms",
  "privacy",
  "join",
  "ticket",
  "tickets",
  "settings",
  "null",
  "undefined",
]);

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;

/**
 * Returns true if the given username is a reserved system identifier.
 */
export function isUsernameReserved(raw: string): boolean {
  return RESERVED_USERNAMES.has(normalizeUsername(raw));
}

/**
 * Validates allowable characters: letters, numbers, underscores, and hyphens.
 * Must start and end with an alphanumeric character (no leading/trailing hyphens or underscores).
 */
export const USERNAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]*[a-zA-Z0-9]$/;

/**
 * Normalizes a raw username for canonical storage in the /usernames uniqueness registry.
 */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Pure validation helper for username input.
 */
export function validateUsername(raw: string): {
  valid: boolean;
  error?: string;
  normalized: string;
} {
  const trimmed = raw.trim();
  const normalized = normalizeUsername(trimmed);

  if (!trimmed) {
    return { valid: false, error: "Username is required.", normalized: "" };
  }

  if (trimmed.length < USERNAME_MIN_LENGTH) {
    return {
      valid: false,
      error: `Username must be at least ${USERNAME_MIN_LENGTH} characters.`,
      normalized,
    };
  }

  if (trimmed.length > USERNAME_MAX_LENGTH) {
    return {
      valid: false,
      error: `Username must not exceed ${USERNAME_MAX_LENGTH} characters.`,
      normalized,
    };
  }

  if (trimmed.length === 2 && !/^[a-zA-Z0-9]{2}$/.test(trimmed)) {
    return {
      valid: false,
      error: "Username must contain only letters, numbers, underscores, or hyphens.",
      normalized,
    };
  }

  if (!USERNAME_REGEX.test(trimmed)) {
    if (/^[_-]/.test(trimmed) || /[_-]$/.test(trimmed)) {
      return {
        valid: false,
        error: "Username cannot start or end with an underscore or hyphen.",
        normalized,
      };
    }
    return {
      valid: false,
      error: "Username can only contain letters, numbers, underscores, and hyphens.",
      normalized,
    };
  }

  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      valid: false,
      error: "This username is reserved and cannot be claimed.",
      normalized,
    };
  }

  return { valid: true, normalized };
}

/**
 * Zod schema for username validation in tRPC inputs.
 */
export const usernameZodSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH, `Username must be at least ${USERNAME_MIN_LENGTH} characters.`)
  .max(USERNAME_MAX_LENGTH, `Username must not exceed ${USERNAME_MAX_LENGTH} characters.`)
  .refine((val) => validateUsername(val).valid, {
    message: "Username must be 3–30 characters, alphanumeric, and not reserved.",
  });

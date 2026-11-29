import { z } from "zod";
import { usernameZodSchema } from "./username";

export const CONTACT_PHONE_MAX_LENGTH = 30;
const CONTACT_PHONE_ALLOWED_CHARS = /^[+]?[0-9\s().-]+$/;

export const contactPhoneZodSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    if (val.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Phone number cannot be empty. Pass null or omit to clear/preserve.",
      });
      return;
    }
    if (val.length > CONTACT_PHONE_MAX_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: `Phone number must not exceed ${CONTACT_PHONE_MAX_LENGTH} characters.`,
      });
      return;
    }
    if (!CONTACT_PHONE_ALLOWED_CHARS.test(val) || val.indexOf("+", 1) !== -1) {
      ctx.addIssue({
        code: "custom",
        message:
          "Phone number can only contain digits, spaces, parentheses, hyphens, and an optional leading '+'.",
      });
      return;
    }
    const digitCount = val.replace(/\D/g, "").length;
    if (digitCount < 7 || digitCount > 15) {
      ctx.addIssue({
        code: "custom",
        message: "Phone number must contain between 7 and 15 digits.",
      });
    }
  });

/**
 * Zod validation schema for updating a user profile.
 * - displayName: required, trimmed, 1–100 characters.
 * - phoneNumber: optional and nullable formatted contact phone string (7–15 digits, <= 30 chars).
 * - username: optional and nullable string (3–30 alphanumeric/underscore/hyphen).
 */
export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required.")
    .max(100, "Display name must not exceed 100 characters."),
  phoneNumber: contactPhoneZodSchema.nullable().optional(),
  username: usernameZodSchema.nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export interface UserProfile {
  uid: string;
  displayName: string;
  username?: string | null;
  email: string;
  phoneNumber: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  emailVerified?: boolean;
}

import { z } from "zod";

/**
 * Zod validation schema for updating a user profile.
 * - displayName: required, trimmed, 1–100 characters.
 * - phoneNumber: optional and nullable string.
 */
export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required.")
    .max(100, "Display name must not exceed 100 characters."),
  phoneNumber: z
    .string()
    .trim()
    .nullable()
    .optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  emailVerified?: boolean;
}

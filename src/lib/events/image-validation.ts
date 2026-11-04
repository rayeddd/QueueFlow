/**
 * Maximum allowable event banner image size: 5 MB (REQ-13).
 */
export const MAX_EVENT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5,242,880 bytes

/**
 * Permitted image MIME types for event banners.
 */
export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_TYPES)[number];

export const ALLOWED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"] as const;

/**
 * Validates an image file's size and MIME type before upload (REQ-13).
 */
export function validateEventImageFile(file: {
  size: number;
  type: string;
  name?: string;
}): { valid: boolean; error?: string } {
  if (file.size <= 0) {
    return {
      valid: false,
      error: "The selected image file is empty.",
    };
  }

  if (file.size > MAX_EVENT_IMAGE_SIZE_BYTES) {
    return {
      valid: false,
      error: "Image file size must not exceed 5 MB.",
    };
  }

  const isMimeValid = ALLOWED_IMAGE_TYPES.includes(file.type as AllowedImageMimeType);
  let isExtValid = true;

  if (file.name) {
    const lowerName = file.name.toLowerCase();
    isExtValid = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  }

  if (!isMimeValid || !isExtValid) {
    return {
      valid: false,
      error: "Please upload a valid image file (JPEG, PNG, WebP, or GIF).",
    };
  }

  return { valid: true };
}

/**
 * Sanitizes and generates a collision-resistant Firebase Storage path for an event image.
 * Follows the pattern: events/{userId}/{timestamp}_{randomId}.{ext}
 */
export function getEventImageStoragePath(userId: string, originalFilename: string): string {
  const cleanUserId = userId.trim();
  const extMatch = originalFilename.match(/\.([a-zA-Z0-9]+)$/);
  const rawExt = extMatch ? extMatch[1].toLowerCase() : "jpg";
  const ext = rawExt === "jpeg" ? "jpg" : rawExt;
  const timestamp = Date.now();
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  return `events/${cleanUserId}/${timestamp}_${randomSuffix}.${ext}`;
}

/**
 * Verifies that a storage URL or path authoritatively belongs to the specified host userId.
 * Prevents unauthorized users from referencing other hosts' storage files, using path
 * traversal, or arbitrary external URLs (architecture §10.3 / REQ-13).
 */
export function isHostStorageUrl(urlOrPath: string, hostUserId: string): boolean {
  if (
    !urlOrPath ||
    typeof urlOrPath !== "string" ||
    !hostUserId ||
    typeof hostUserId !== "string"
  ) {
    return false;
  }

  const trimmedUrl = urlOrPath.trim();
  const trimmedHost = hostUserId.trim();
  if (!trimmedUrl || !trimmedHost) return false;

  // Reject path traversal and null byte injections
  if (
    trimmedUrl.includes("..") ||
    trimmedUrl.includes("\0") ||
    /%2e/i.test(trimmedUrl)
  ) {
    return false;
  }

  // 1. Direct or root-relative storage path: "events/{userId}/{fileName}"
  const normalizedPath = trimmedUrl.replace(/^\/+/, "");
  if (normalizedPath.startsWith("events/")) {
    const expectedPrefix = `events/${trimmedHost}/`;
    if (!normalizedPath.startsWith(expectedPrefix)) return false;
    const remaining = normalizedPath.slice(expectedPrefix.length);
    // Filename must exist, cannot be empty, and cannot contain subdirectories
    return remaining.length > 0 && !remaining.includes("/");
  }

  // 2. HTTP URL (Firebase Storage or Google Cloud Storage)
  try {
    const parsed = new URL(trimmedUrl);

    // Only allow secure HTTPS protocol
    if (parsed.protocol !== "https:") return false;

    let objectPath = "";

    if (parsed.hostname === "firebasestorage.googleapis.com") {
      // Pathname must be /v0/b/{bucket}/o/{objectPath}
      const match = parsed.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/);
      if (!match) return false;
      try {
        objectPath = decodeURIComponent(match[1]);
      } catch {
        return false;
      }
    } else if (parsed.hostname === "storage.googleapis.com") {
      // Pathname must be /{bucket}/{objectPath}
      const match = parsed.pathname.match(/^\/[^/]+\/(.+)$/);
      if (!match) return false;
      try {
        objectPath = decodeURIComponent(match[1]);
      } catch {
        return false;
      }
    } else {
      // External hosts are rejected
      return false;
    }

    // Verify objectPath does not contain traversal after decoding
    if (objectPath.includes("..") || objectPath.includes("\0")) return false;

    // Object path must strictly start with events/{hostUserId}/
    const expectedPrefix = `events/${trimmedHost}/`;
    if (!objectPath.startsWith(expectedPrefix)) return false;

    const remaining = objectPath.slice(expectedPrefix.length);
    // Filename must exist and cannot have subdirectories
    return remaining.length > 0 && !remaining.includes("/");
  } catch {
    return false;
  }
}

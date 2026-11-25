import { z } from "zod";

const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export interface ParsedYouTubeUrl {
  valid: boolean;
  videoId: string | null;
  watchUrl: string | null;
  embedUrl: string | null;
  error?: string;
}

const INVALID_YOUTUBE_MESSAGE =
  "Enter a valid YouTube URL (youtube.com/watch?v=..., youtu.be/..., /embed/..., or /shorts/...).";

/**
 * Extracts and strictly validates an 11-character YouTube video ID from supported URL formats.
 * Rejects non-HTTP(S) schemes, unsupported hostnames, and malformed video IDs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidateId: string | null = null;
  const segments = parsed.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "www.youtu.be") {
    if (segments.length === 1) {
      candidateId = segments[0];
    }
  } else if (segments[0] === "watch" && segments.length === 1) {
    candidateId = parsed.searchParams.get("v");
  } else if (
    (segments[0] === "embed" || segments[0] === "shorts") &&
    segments.length === 2
  ) {
    candidateId = segments[1];
  }

  if (!candidateId || !YOUTUBE_VIDEO_ID_REGEX.test(candidateId)) {
    return null;
  }

  return candidateId;
}

/**
 * Parses an optional YouTube URL into canonical watch & privacy-enhanced embed URLs.
 * Empty strings, null, and undefined resolve cleanly with valid: true and null URLs.
 */
export function parseYouTubeUrl(url: string | null | undefined): ParsedYouTubeUrl {
  if (url === null || url === undefined) {
    return { valid: true, videoId: null, watchUrl: null, embedUrl: null };
  }

  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return { valid: true, videoId: null, watchUrl: null, embedUrl: null };
  }

  const videoId = extractYouTubeVideoId(trimmed);
  if (!videoId) {
    return {
      valid: false,
      videoId: null,
      watchUrl: null,
      embedUrl: null,
      error: INVALID_YOUTUBE_MESSAGE,
    };
  }

  return {
    valid: true,
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
  };
}

/**
 * Returns a privacy-enhanced embed URL only when the stored value is a valid YouTube URL.
 */
export function getYouTubeEmbedUrl(url: string | null | undefined): string | null {
  const parsed = parseYouTubeUrl(url);
  return parsed.valid ? parsed.embedUrl : null;
}

/**
 * Returns the normalized canonical watch URL only when valid, or null otherwise.
 */
export function getYouTubeWatchUrl(url: string | null | undefined): string | null {
  const parsed = parseYouTubeUrl(url);
  return parsed.valid ? parsed.watchUrl : null;
}

/**
 * Server/client Zod schema for optional `youtubeVideoUrl`.
 * Normalizes empty strings to `null` and valid URLs to canonical watch URLs.
 */
export const youtubeVideoUrlSchema = z
  .string()
  .trim()
  .max(1000, "YouTube URL cannot exceed 1000 characters")
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;

    const parsed = parseYouTubeUrl(val);
    if (!parsed.valid || !parsed.watchUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.error || INVALID_YOUTUBE_MESSAGE,
      });
      return z.NEVER;
    }

    return parsed.watchUrl;
  });


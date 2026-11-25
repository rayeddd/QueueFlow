import { describe, it, expect } from "vitest";
import {
  extractYouTubeVideoId,
  parseYouTubeUrl,
  getYouTubeEmbedUrl,
  getYouTubeWatchUrl,
  youtubeVideoUrlSchema,
} from "@/lib/events/youtube";

const VALID_ID = "dQw4w9WgXcQ";

describe("YouTube URL utilities and schema", () => {
  it("extracts video IDs from supported YouTube URL formats", () => {
    const urls = [
      `https://www.youtube.com/watch?v=${VALID_ID}`,
      `https://youtube.com/watch?v=${VALID_ID}&t=42s`,
      `https://m.youtube.com/watch?v=${VALID_ID}&feature=share`,
      `https://youtu.be/${VALID_ID}`,
      `https://youtu.be/${VALID_ID}?si=abcdef12345`,
      `https://www.youtube.com/embed/${VALID_ID}`,
      `https://www.youtube.com/shorts/${VALID_ID}?feature=share`,
      `https://www.youtube-nocookie.com/embed/${VALID_ID}`,
      `  http://youtube.com/watch?v=${VALID_ID}  `,
    ];

    for (const url of urls) {
      expect(extractYouTubeVideoId(url)).toBe(VALID_ID);
      const parsed = parseYouTubeUrl(url);
      expect(parsed.valid).toBe(true);
      expect(parsed.videoId).toBe(VALID_ID);
      expect(parsed.watchUrl).toBe(`https://www.youtube.com/watch?v=${VALID_ID}`);
      expect(parsed.embedUrl).toBe(`https://www.youtube-nocookie.com/embed/${VALID_ID}?rel=0`);
    }
  });

  it("treats empty, whitespace, null, and undefined values as valid empty optionals", () => {
    for (const emptyVal of ["", "   ", null, undefined]) {
      const parsed = parseYouTubeUrl(emptyVal);
      expect(parsed).toEqual({
        valid: true,
        videoId: null,
        watchUrl: null,
        embedUrl: null,
      });
      expect(getYouTubeEmbedUrl(emptyVal)).toBeNull();
      expect(getYouTubeWatchUrl(emptyVal)).toBeNull();
    }
  });

  it("rejects unsupported domains, non-HTTP(S) schemes, and malformed IDs", () => {
    const invalidUrls = [
      "not-a-url",
      "https://vimeo.com/12345678",
      `https://evil-youtube.com/watch?v=${VALID_ID}`,
      `javascript:alert('${VALID_ID}')`,
      "data:text/html,<script>alert(1)</script>",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/watch?v=toolong123456",
      "https://www.youtube.com/watch",
      "https://www.youtube.com/channel/UC1234567890",
      "https://youtu.be/",
      "https://www.youtube.com/watch?v=bad$chars!1",
    ];

    for (const badUrl of invalidUrls) {
      expect(extractYouTubeVideoId(badUrl)).toBeNull();
      const parsed = parseYouTubeUrl(badUrl);
      expect(parsed.valid).toBe(false);
      expect(parsed.videoId).toBeNull();
      expect(parsed.embedUrl).toBeNull();
      expect(parsed.watchUrl).toBeNull();
      expect(parsed.error).toBeTruthy();
      expect(getYouTubeEmbedUrl(badUrl)).toBeNull();
      expect(getYouTubeWatchUrl(badUrl)).toBeNull();
    }
  });

  it("validates and normalizes youtubeVideoUrlSchema properly", () => {
    expect(youtubeVideoUrlSchema.parse(undefined)).toBeUndefined();
    expect(youtubeVideoUrlSchema.parse(null)).toBeNull();
    expect(youtubeVideoUrlSchema.parse("")).toBeNull();
    expect(youtubeVideoUrlSchema.parse("   ")).toBeNull();
    expect(youtubeVideoUrlSchema.parse(`https://youtu.be/${VALID_ID}?si=xyz`)).toBe(
      `https://www.youtube.com/watch?v=${VALID_ID}`
    );

    expect(() =>
      youtubeVideoUrlSchema.parse("https://vimeo.com/999999")
    ).toThrow();
    expect(() =>
      youtubeVideoUrlSchema.parse("javascript:alert(1)")
    ).toThrow();
  });
});


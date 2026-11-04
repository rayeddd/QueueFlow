import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  validateEventImageFile,
  getEventImageStoragePath,
  isHostStorageUrl,
  MAX_EVENT_IMAGE_SIZE_BYTES,
} from "@/lib/events/image-validation";
import { EventImageUploader } from "@/components/events/EventImageUploader";

describe("Task 5.5: Event Cover Image Upload & Storage Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /* -------------------------------------------------------------------------- */
  /* 1. File Type & Size Validation (image-validation.ts)                        */
  /* -------------------------------------------------------------------------- */
  describe("validateEventImageFile", () => {
    it("accepts valid image formats under 5 MB", () => {
      const validTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
      for (const mimeType of validTypes) {
        const file = new File(["dummy content"], "banner.jpg", { type: mimeType });
        const result = validateEventImageFile(file);
        expect(result.valid).toBe(true);
        expect(result.error).toBeUndefined();
      }
    });

    it("rejects non-image MIME types", () => {
      const invalidTypes = [
        "application/pdf",
        "text/plain",
        "text/html",
        "application/javascript",
        "video/mp4",
        "image/svg+xml",
      ];
      for (const mimeType of invalidTypes) {
        const file = new File(["content"], "document.pdf", { type: mimeType });
        const result = validateEventImageFile(file);
        expect(result.valid).toBe(false);
        expect(result.error).toContain("Please upload a valid image file");
      }
    });

    it("accepts an image exactly at the 5 MB limit", () => {
      const exactFile = {
        name: "banner.png",
        type: "image/png",
        size: MAX_EVENT_IMAGE_SIZE_BYTES,
      } as unknown as File;

      const result = validateEventImageFile(exactFile);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it("rejects an image exceeding the 5 MB limit", () => {
      const oversizedFile = {
        name: "banner.png",
        type: "image/png",
        size: MAX_EVENT_IMAGE_SIZE_BYTES + 1,
      } as unknown as File;

      const result = validateEventImageFile(oversizedFile);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("Image file size must not exceed 5 MB");
    });

    it("rejects empty files (0 bytes)", () => {
      const emptyFile = {
        name: "empty.png",
        type: "image/png",
        size: 0,
      } as unknown as File;

      const result = validateEventImageFile(emptyFile);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("The selected image file is empty");
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 2. Storage Path Generation & Path Scoping Checks                            */
  /* -------------------------------------------------------------------------- */
  describe("getEventImageStoragePath", () => {
    it("generates a path scoped strictly to the host user ID under events/{userId}/", () => {
      const userId = "host-user-abc-123";
      const path = getEventImageStoragePath(userId, "my photo.jpeg");

      expect(path.startsWith(`events/${userId}/`)).toBe(true);
      // Normalized extension for jpeg is .jpg
      expect(path.endsWith(".jpg")).toBe(true);
      expect(path).not.toContain("my photo");
    });

    it("falls back to .jpg extension if file has no extension", () => {
      const userId = "host-user-456";
      const path = getEventImageStoragePath(userId, "filename_without_ext");
      expect(path.startsWith(`events/${userId}/`)).toBe(true);
      expect(path.endsWith(".jpg")).toBe(true);
    });
  });

  describe("isHostStorageUrl", () => {
    const hostUserId = "host-uid-999";

    it("accepts a raw storage path matching the host userId", () => {
      expect(isHostStorageUrl(`events/${hostUserId}/1234_abc.png`, hostUserId)).toBe(true);
      expect(isHostStorageUrl(`/events/${hostUserId}/1234_abc.png`, hostUserId)).toBe(true);
    });

    it("rejects a raw storage path for a different user", () => {
      expect(isHostStorageUrl("events/other-user-888/1234_abc.png", hostUserId)).toBe(false);
    });

    it("accepts a full Firebase Storage download URL belonging to the host", () => {
      const validUrl = `https://firebasestorage.googleapis.com/v0/b/bucket-name.appspot.com/o/events%2F${hostUserId}%2F1730000000_banner.jpg?alt=media&token=xyz`;
      expect(isHostStorageUrl(validUrl, hostUserId)).toBe(true);
    });

    it("rejects a full Firebase Storage download URL belonging to another user", () => {
      const victimUrl = `https://firebasestorage.googleapis.com/v0/b/bucket-name.appspot.com/o/events%2Fattacker-uid%2F1730000000_banner.jpg?alt=media&token=xyz`;
      expect(isHostStorageUrl(victimUrl, hostUserId)).toBe(false);
    });

    it("rejects arbitrary external URLs", () => {
      expect(isHostStorageUrl("https://malicious.com/fake-image.png", hostUserId)).toBe(false);
      expect(isHostStorageUrl("javascript:alert(1)", hostUserId)).toBe(false);
      expect(isHostStorageUrl("", hostUserId)).toBe(false);
    });

    it("rejects adversarial path traversal in raw paths", () => {
      expect(
        isHostStorageUrl(`events/${hostUserId}/../../events/attacker/pic.jpg`, hostUserId)
      ).toBe(false);
      expect(
        isHostStorageUrl(`/events/${hostUserId}/../victim/pic.jpg`, hostUserId)
      ).toBe(false);
      expect(
        isHostStorageUrl(`events/${hostUserId}/%2e%2e/pic.jpg`, hostUserId)
      ).toBe(false);
    });

    it("rejects adversarial encoded path traversal in download URLs", () => {
      const traversalUrl = `https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2F${hostUserId}%2F..%2F..%2Fevents%2Fattacker%2Fpic.jpg?alt=media`;
      expect(isHostStorageUrl(traversalUrl, hostUserId)).toBe(false);
    });

    it("rejects an attacker who embeds the target host UID in the filename", () => {
      const spoofedUrl = `https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fattacker-uid%2Fevents%2F${hostUserId}%2Fpic.jpg?alt=media`;
      expect(isHostStorageUrl(spoofedUrl, hostUserId)).toBe(false);
    });

    it("rejects query parameter manipulation attempting to spoof host path", () => {
      const spoofedQueryUrl = `https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2Fattacker-uid%2Fpic.jpg?alt=media&fake=/events/${hostUserId}/`;
      expect(isHostStorageUrl(spoofedQueryUrl, hostUserId)).toBe(false);
    });

    it("rejects malformed Firebase Storage URLs", () => {
      expect(
        isHostStorageUrl("https://firebasestorage.googleapis.com/not-v0/b/bucket/o/events", hostUserId)
      ).toBe(false);
      expect(
        isHostStorageUrl(`https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2F${hostUserId}%2F`, hostUserId)
      ).toBe(false);
      expect(
        isHostStorageUrl(`https://firebasestorage.googleapis.com/v0/b/bucket/o/events%2F${hostUserId}%2Fsubfolder%2Fpic.jpg`, hostUserId)
      ).toBe(false);
    });

    it("rejects unencrypted HTTP storage URLs", () => {
      expect(
        isHostStorageUrl(
          `http://firebasestorage.googleapis.com/v0/b/bucket/o/events%2F${hostUserId}%2Fpic.jpg`,
          hostUserId
        )
      ).toBe(false);
    });
  });

  /* -------------------------------------------------------------------------- */
  /* 3. EventImageUploader UI Component Rendering                                */
  /* -------------------------------------------------------------------------- */
  describe("EventImageUploader Component", () => {
    it("renders empty dropzone state with upload instructions and formats when no value", () => {
      const html = renderToStaticMarkup(
        <EventImageUploader
          userId="test-host-uid"
          value={null}
          onChange={() => {}}
        />
      );

      expect(html).toContain("Upload Event Banner (Optional)");
      expect(html).toContain("Drag &amp; drop or tap to browse");
      expect(html).toContain("5 MB");
      expect(html).toContain("JPEG");
      expect(html).toContain("PNG");
      expect(html).toContain("WebP");
      expect(html).toContain("GIF");
      expect(html).toContain('data-testid="event-image-dropzone"');
    });

    it("renders image preview and change/remove action buttons when value is provided", () => {
      const testImageUrl = "https://firebasestorage.googleapis.com/v0/b/bucket.appspot.com/o/events%2Ftest-host-uid%2Ftest.jpg?alt=media";
      const html = renderToStaticMarkup(
        <EventImageUploader
          userId="test-host-uid"
          value={testImageUrl}
          onChange={() => {}}
        />
      );

      expect(html).toContain('data-testid="event-image-preview"');
      expect(html).toContain('src="' + testImageUrl + '"');
      expect(html).toContain('data-testid="event-image-change-btn"');
      expect(html).toContain('data-testid="event-image-remove-btn"');
      expect(html).toContain("Change Image");
      expect(html).toContain("Remove");
      // Touch target compliance: buttons must have min-h-[44px]
      expect(html).toContain("min-h-[44px]");
    });

    it("disables file input and dropzone when disabled prop is true", () => {
      const html = renderToStaticMarkup(
        <EventImageUploader
          userId="test-host-uid"
          value={null}
          onChange={() => {}}
          disabled={true}
        />
      );

      expect(html).toContain("opacity-50");
      expect(html).toContain("cursor-not-allowed");
      expect(html).toContain('disabled=""');
    });
  });
});

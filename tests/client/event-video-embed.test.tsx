import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventVideoEmbed } from "@/components/events/EventVideoEmbed";
import { EventVideoField } from "@/components/events/EventVideoField";

describe("EventVideoEmbed", () => {
  it("renders a privacy-enhanced 16:9 YouTube iframe without autoplay and a fallback link when URL is valid", () => {
    const html = renderToStaticMarkup(
      <EventVideoEmbed
        url="https://youtu.be/dQw4w9WgXcQ?si=test123"
        title="Dermatology Clinic Walk-in"
      />
    );

    expect(html).toContain('data-testid="event-video-embed-section"');
    expect(html).toContain(
      'src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"'
    );
    expect(html).not.toContain("autoplay=1");
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('title="Event preview: Dermatology Clinic Walk-in"');
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
    expect(html).toContain("Watch on YouTube");
  });

  it("renders nothing when the URL is missing, null, or invalid", () => {
    expect(renderToStaticMarkup(<EventVideoEmbed url={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<EventVideoEmbed url={null} />)).toBe("");
    expect(renderToStaticMarkup(<EventVideoEmbed url="   " />)).toBe("");
    expect(
      renderToStaticMarkup(<EventVideoEmbed url="https://vimeo.com/123456" />)
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <EventVideoEmbed url="javascript:alert(1)" />
      )
    ).toBe("");
  });
});

describe("EventVideoField", () => {
  it("renders optional label and helper text when empty", () => {
    const html = renderToStaticMarkup(
      <EventVideoField value="" onChange={vi.fn()} />
    );

    expect(html).toContain("Event video");
    expect(html).toContain("(optional)");
    expect(html).toContain('placeholder="https://www.youtube.com/watch?v=..."');
    expect(html).not.toContain('data-testid="youtube-url-error"');
    expect(html).not.toContain('data-testid="event-video-embed-section"');
  });

  it("renders validation error and aria-invalid when an invalid URL is provided", () => {
    const html = renderToStaticMarkup(
      <EventVideoField
        value="https://example.com/video"
        onChange={vi.fn()}
      />
    );

    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('data-testid="youtube-url-error"');
    expect(html).not.toContain('data-testid="event-video-embed-section"');
  });

  it("renders a live compact preview and clear control when a valid YouTube URL is provided", () => {
    const html = renderToStaticMarkup(
      <EventVideoField
        value="https://www.youtube.com/shorts/dQw4w9WgXcQ"
        onChange={vi.fn()}
      />
    );

    expect(html).toContain('aria-invalid="false"');
    expect(html).toContain('data-testid="clear-youtube-url"');
    expect(html).toContain("Remove");
    expect(html).toContain('data-testid="event-video-embed-section"');
    expect(html).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
  });
});

"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Video, ExternalLink, PlayCircle } from "lucide-react";
import { parseYouTubeUrl } from "@/lib/events/youtube";
import { pageSectionVariants } from "@/lib/motion/presets";

export interface EventVideoEmbedProps {
  url: string | null | undefined;
  title?: string;
  compact?: boolean;
  heading?: string;
}

/**
 * Renders a secure, privacy-enhanced 16:9 YouTube embed for valid URLs.
 * Returns null if no valid YouTube URL is present (never exposes arbitrary iframe sources).
 */
export function EventVideoEmbed({
  url,
  title = "Event video",
  compact = false,
  heading = "Event preview",
}: EventVideoEmbedProps) {
  const parsed = parseYouTubeUrl(url);
  const [embedBlocked, setEmbedBlocked] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  if (!parsed.valid || !parsed.embedUrl || !parsed.watchUrl || !parsed.videoId) {
    return null;
  }

  const iframeTitle = title ? `Event preview: ${title}` : "Event video preview";

  return (
    <motion.section
      variants={shouldReduceMotion ? undefined : pageSectionVariants}
      initial={shouldReduceMotion ? false : "hidden"}
      animate={shouldReduceMotion ? undefined : "visible"}
      aria-label={heading}
      className={
        compact
          ? "rounded-2xl bg-[#0B0A1A]/70 border border-white/10 overflow-hidden"
          : "p-5 sm:p-6 rounded-3xl bg-[#131127]/70 backdrop-blur-md border border-white/10 shadow-xl flex flex-col gap-4"
      }
      data-testid="event-video-embed-section"
    >
      <div
        className={
          compact
            ? "px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-[#131127]/60"
            : "flex items-center justify-between gap-3 flex-wrap"
        }
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/25 flex items-center justify-center shrink-0">
            <Video className="w-4 h-4 text-rose-400" />
          </div>
          <div>
            <h2 className={compact ? "text-xs font-semibold text-white" : "text-lg sm:text-xl font-semibold text-white"}>
              {heading}
            </h2>
            {!compact && (
              <p className="text-xs text-slate-400">
                Hosted preview via privacy-enhanced YouTube player
              </p>
            )}
          </div>
        </div>

        <a
          href={parsed.watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-cyan-300 hover:text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 transition-colors"
        >
          <span>Watch on YouTube</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {embedBlocked ? (
        <div
          className="aspect-video w-full rounded-2xl bg-[#0B0A1A]/90 border border-white/10 flex flex-col items-center justify-center p-6 text-center gap-3"
          data-testid="event-video-fallback"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
            <PlayCircle className="w-6 h-6 text-rose-400" />
          </div>
          <div className="max-w-sm">
            <p className="text-sm font-semibold text-white mb-1">
              Embedded playback is unavailable
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Your browser or network settings may block embedded players. You can still watch this preview directly on YouTube.
            </p>
          </div>
          <a
            href={parsed.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 inline-flex items-center gap-2 transition-all shadow-md"
          >
            <span>Open on YouTube</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : (
        <div className={compact ? "aspect-video w-full bg-black" : "aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10 shadow-inner"}>
          <iframe
            key={parsed.embedUrl}
            src={parsed.embedUrl}
            title={iframeTitle}
            loading="lazy"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onError={() => setEmbedBlocked(true)}
            className="w-full h-full border-0"
            data-testid="event-video-iframe"
          />
        </div>
      )}
    </motion.section>
  );
}

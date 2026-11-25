"use client";

import React, { useId } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Video, AlertCircle, X } from "lucide-react";
import { parseYouTubeUrl } from "@/lib/events/youtube";
import { EventVideoEmbed } from "@/components/events/EventVideoEmbed";
import { feedbackVariants } from "@/lib/motion/presets";

export interface EventVideoFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * Shared optional YouTube video URL field for Create and Edit event forms.
 * Validates supported YouTube URL formats and renders a live privacy-enhanced preview when valid.
 */
export function EventVideoField({
  value,
  onChange,
  disabled = false,
}: EventVideoFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const helpId = useId();

  const trimmed = value.trim();
  const parsed = parseYouTubeUrl(value);
  const hasError = trimmed.length > 0 && !parsed.valid;
  const hasValidPreview = trimmed.length > 0 && parsed.valid && Boolean(parsed.embedUrl);

  return (
    <div className="space-y-2.5 p-4 sm:p-5 rounded-2xl bg-black/25 border border-white/10">
      <div className="flex items-start justify-between gap-2">
        <div>
          <label
            htmlFor={inputId}
            className="text-sm font-medium text-slate-200 flex items-center gap-2"
          >
            <span>Event video</span>
            <span className="text-slate-400 text-xs font-normal">(optional)</span>
          </label>
          <p className="text-xs text-slate-400 mt-0.5">
            Give attendees a preview of what to expect at your event.
          </p>
        </div>

        {trimmed.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange("")}
            aria-label="Remove event video"
            data-testid="clear-youtube-url"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors shrink-0 disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
            <span>Remove</span>
          </button>
        )}
      </div>

      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
          <Video className="w-4 h-4 text-rose-400/80" />
        </div>
        <input
          id={inputId}
          type="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder="https://www.youtube.com/watch?v=..."
          aria-invalid={hasError}
          aria-describedby={hasError ? `${helpId} ${errorId}` : helpId}
          data-testid="youtube-url-input"
          className={`w-full bg-white/[0.04] border rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 transition-all ${
            hasError
              ? "border-rose-500/60 focus:border-rose-500 focus:ring-rose-500"
              : "border-white/10 focus:border-cyan-500/50 focus:ring-cyan-500/50"
          }`}
        />
      </div>

      <p id={helpId} className="text-xs text-slate-400 leading-relaxed">
        Add a YouTube video to introduce your event. Attendees can watch it from the event details page.
      </p>

      <AnimatePresence mode="wait">
        {hasError && parsed.error && (
          <motion.div
            key="video-error"
            id={errorId}
            role="alert"
            variants={feedbackVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            data-testid="youtube-url-error"
            className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{parsed.error}</span>
          </motion.div>
        )}

        {hasValidPreview && (
          <motion.div
            key={`preview-${parsed.videoId}`}
            variants={feedbackVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="pt-1"
            data-testid="host-video-preview"
          >
            <EventVideoEmbed
              url={parsed.watchUrl}
              title="Host video preview"
              heading="Video preview"
              compact
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

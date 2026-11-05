"use client";

import React from "react";
import { motion } from "framer-motion";
import { Sparkles, Clock, Volume2, VolumeX, X } from "lucide-react";
import { formatTimestamp } from "./TicketView";

export interface TicketStatusAlertProps {
  status: "NEXT" | "CALLED";
  displayToken?: string;
  calledAt?: string | { toDate?: () => Date } | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onDismiss: () => void;
  className?: string;
}

export function TicketStatusAlert({
  status,
  displayToken,
  calledAt,
  soundEnabled,
  onToggleSound,
  onDismiss,
  className = "",
}: TicketStatusAlertProps) {
  const isCalled = status === "CALLED";
  const calledTimeStr = isCalled ? formatTimestamp(calledAt) : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.98 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      role={isCalled ? "alert" : "status"}
      aria-live={isCalled ? "assertive" : "polite"}
      data-testid={isCalled ? "ticket-status-alert-called" : "ticket-status-alert-next"}
      className={`relative w-full rounded-3xl overflow-hidden p-5 transition-all text-left shadow-xl ${
        isCalled
          ? "bg-gradient-to-r from-emerald-600/30 via-emerald-500/20 to-cyan-500/20 border-2 border-emerald-400/50 shadow-emerald-950/40"
          : "bg-cyan-500/15 border border-cyan-500/35 shadow-cyan-950/20"
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3.5 flex-1 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-lg ${
              isCalled
                ? "bg-emerald-500 text-emerald-950 shadow-emerald-500/30 animate-pulse"
                : "bg-cyan-500/20 text-cyan-300 shadow-cyan-500/20"
            }`}
            aria-hidden="true"
          >
            {isCalled ? <Sparkles className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
          </div>

          <div className="flex-1 min-w-0 pr-1">
            <h2
              data-testid={isCalled ? "ticket-called-heading" : "ticket-next-heading"}
              className={`font-black tracking-tight ${
                isCalled
                  ? "text-base sm:text-lg text-white"
                  : "text-sm sm:text-base text-cyan-200 uppercase tracking-wider"
              }`}
            >
              {isCalled ? (
                <>IT&apos;S YOUR TURN!{displayToken ? ` (${displayToken})` : ""}</>
              ) : (
                <>You&apos;re Next in Line{displayToken ? ` (${displayToken})` : ""}</>
              )}
            </h2>

            <p
              className={`text-xs sm:text-sm mt-0.5 leading-snug ${
                isCalled ? "text-emerald-200/90" : "text-slate-200"
              }`}
            >
              {isCalled
                ? "Your ticket is currently being called. Please proceed immediately to the service counter."
                : "Please be ready near the service point. You will be called shortly."}
            </p>

            {calledTimeStr && (
              <span className="inline-block mt-2 text-[10px] font-mono font-medium text-emerald-300/80">
                Called at {calledTimeStr}
              </span>
            )}
          </div>
        </div>

        {/* Top-right Controls: Sound Toggle and Dismiss */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? "Mute alert sound" : "Unmute alert sound"}
            title={soundEnabled ? "Mute alert sound" : "Unmute alert sound"}
            className={`p-1.5 sm:px-2.5 sm:py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
              soundEnabled
                ? isCalled
                  ? "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30"
                  : "bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/30"
                : "bg-white/5 hover:bg-white/10 text-slate-400 border border-white/10"
            }`}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-[11px]">Sound On</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-[11px]">Muted</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss alert"
            title="Dismiss alert"
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}


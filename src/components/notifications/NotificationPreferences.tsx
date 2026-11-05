"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Volume2,
  VolumeX,
  Smartphone,
  SmartphoneNfc,
  Sparkles,
  X,
  Check,
  Info,
  Sliders,
} from "lucide-react";
import {
  isVibrationSupported,
  playGettingCloserChime,
  playNextInLineChime,
  playCalledChime,
  triggerGettingCloserVibration,
  triggerNextVibration,
  triggerCalledVibration,
  unlockAudioContext,
  getNotificationCategoryPreferences,
  setNotificationCategoryPreferences,
  type NotificationCategoryPreferences,
} from "@/lib/tickets/alerts";

export interface NotificationPreferencesProps {
  isOpen: boolean;
  onClose: () => void;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
  vibrationEnabled: boolean;
  onToggleVibration: (enabled: boolean) => void;
}

export function NotificationPreferences({
  isOpen,
  onClose,
  soundEnabled,
  onToggleSound,
  vibrationEnabled,
  onToggleVibration,
}: NotificationPreferencesProps) {
  const [categories, setCategories] = useState<NotificationCategoryPreferences>(() =>
    getNotificationCategoryPreferences()
  );
  const [vibrationSupported] = useState<boolean>(() => isVibrationSupported());
  const [previewFeedback, setPreviewFeedback] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const handleToggleCategory = (key: keyof NotificationCategoryPreferences) => {
    const updated = { ...categories, [key]: !categories[key] };
    setCategories(updated);
    setNotificationCategoryPreferences(updated);
  };

  const handlePreviewSound = (level: 1 | 2 | 3) => {
    unlockAudioContext();
    if (level === 1) {
      playGettingCloserChime({ force: true });
      setPreviewFeedback("Playing Level 1 Chime (1 gentle tone)");
    } else if (level === 2) {
      playNextInLineChime({ force: true });
      setPreviewFeedback("Playing Level 2 Chime (2 ascending tones)");
    } else if (level === 3) {
      playCalledChime({ force: true });
      setPreviewFeedback("Playing Level 3 Chime (3 urgent tones)");
    }
    setTimeout(() => setPreviewFeedback(null), 2500);
  };

  const handlePreviewVibration = (level: 1 | 2 | 3) => {
    if (!vibrationSupported) {
      setPreviewFeedback("Vibration not supported on this browser/platform");
      setTimeout(() => setPreviewFeedback(null), 3000);
      return;
    }
    if (level === 1) {
      triggerGettingCloserVibration({ force: true });
      setPreviewFeedback("Testing Level 1 Vibration (Short pulse)");
    } else if (level === 2) {
      triggerNextVibration({ force: true });
      setPreviewFeedback("Testing Level 2 Vibration (Double pulse)");
    } else if (level === 3) {
      triggerCalledVibration({ force: true });
      setPreviewFeedback("Testing Level 3 Vibration (Urgent triple pulse)");
    }
    setTimeout(() => setPreviewFeedback(null), 2500);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            aria-hidden="true"
          />

          {/* Modal / Bottom Sheet Panel */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-preferences-title"
            initial={{ y: "100%", opacity: 0.5 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="relative w-full max-w-lg max-h-[90vh] bg-[#131127] border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-100 selection:bg-cyan-500/30"
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 sm:p-6 border-b border-white/10 bg-[#16132f]/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 flex items-center justify-center">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h2
                    id="notification-preferences-title"
                    className="text-base sm:text-lg font-bold text-white tracking-tight"
                  >
                    Alert & Notification Settings
                  </h2>
                  <p className="text-xs text-slate-400">
                    Customize your turn proximity alerts and previews
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content Area */}
            <div className="p-5 sm:p-6 space-y-6 overflow-y-auto">
              {/* Feedback toast banner */}
              {previewFeedback && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="preview-feedback-toast"
                  className="px-3.5 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-semibold flex items-center gap-2 animate-fadeIn"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{previewFeedback}</span>
                </div>
              )}

              {/* Master Switches Section */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Alert Methods
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Sound Alerts Switch */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          soundEnabled
                            ? "bg-cyan-500/10 text-cyan-300 border border-cyan-500/20"
                            : "bg-white/5 text-slate-400"
                        }`}
                      >
                        {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white">Audio Chimes</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {soundEnabled ? "Enabled" : "Muted"}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={soundEnabled}
                      onClick={() => onToggleSound(!soundEnabled)}
                      aria-label={soundEnabled ? "Disable audio chimes" : "Enable audio chimes"}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-cyan-500 ${
                        soundEnabled ? "bg-cyan-500" : "bg-white/10"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          soundEnabled ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Vibration Switch */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          vibrationEnabled && vibrationSupported
                            ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                            : "bg-white/5 text-slate-400"
                        }`}
                      >
                        {vibrationEnabled && vibrationSupported ? (
                          <SmartphoneNfc className="w-4 h-4" />
                        ) : (
                          <Smartphone className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white">Vibration</span>
                          {!vibrationSupported && (
                            <span className="text-[9px] font-mono font-medium px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                              Unsupported
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {!vibrationSupported
                            ? "Not available"
                            : vibrationEnabled
                            ? "Active"
                            : "Disabled"}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={vibrationEnabled && vibrationSupported}
                      disabled={!vibrationSupported}
                      onClick={() => onToggleVibration(!vibrationEnabled)}
                      aria-label={vibrationEnabled ? "Disable vibration" : "Enable vibration"}
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                        !vibrationSupported
                          ? "bg-white/5 opacity-50 cursor-not-allowed"
                          : vibrationEnabled
                          ? "bg-emerald-500 cursor-pointer"
                          : "bg-white/10 cursor-pointer"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          vibrationEnabled && vibrationSupported ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {!vibrationSupported && (
                  <p className="text-[11px] text-slate-400 leading-relaxed px-1">
                    <span className="text-amber-300/90 font-medium">Platform Note:</span> Device
                    vibration is not supported in iOS Safari or desktop browsers. In-tab audio chimes,
                    banner alerts, and document title flashing will be used instead.
                  </p>
                )}
              </div>

              {/* Interactive Audio & Haptic Previews */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Interactive Alert Previews
                  </span>
                  <span className="text-[10px] text-cyan-300/80 font-mono">
                    Tap to test sound & vibration
                  </span>
                </div>

                <div className="space-y-2.5">
                  {/* Level 1: Getting Closer */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 hover:border-white/10 transition-colors">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center text-[10px] font-bold">
                          1
                        </span>
                        <div>
                          <div className="text-xs font-bold text-white">Getting Closer</div>
                          <div className="text-[11px] text-slate-400">2 people ahead of you</div>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 font-medium">
                        1 Tone • Short Pulse
                      </span>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handlePreviewSound(1)}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-cyan-200 flex items-center justify-center gap-1.5 transition-colors border border-cyan-500/20"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Preview Sound</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePreviewVibration(1)}
                        disabled={!vibrationSupported}
                        className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
                          vibrationSupported
                            ? "bg-white/5 hover:bg-white/10 text-slate-200 border-white/10"
                            : "bg-white/[0.02] text-slate-500 border-white/5 cursor-not-allowed"
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Test Vibration</span>
                      </button>
                    </div>
                  </div>

                  {/* Level 2: Up Next */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 hover:border-white/10 transition-colors">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center text-[10px] font-bold">
                          2
                        </span>
                        <div>
                          <div className="text-xs font-bold text-white">Up Next</div>
                          <div className="text-[11px] text-slate-400">1 or 0 people ahead (Waiting)</div>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 font-medium">
                        2 Tones • Double Pulse
                      </span>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handlePreviewSound(2)}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-cyan-200 flex items-center justify-center gap-1.5 transition-colors border border-cyan-500/20"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Preview Sound</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePreviewVibration(2)}
                        disabled={!vibrationSupported}
                        className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
                          vibrationSupported
                            ? "bg-white/5 hover:bg-white/10 text-slate-200 border-white/10"
                            : "bg-white/[0.02] text-slate-500 border-white/5 cursor-not-allowed"
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Test Vibration</span>
                      </button>
                    </div>
                  </div>

                  {/* Level 3: It's Your Turn */}
                  <div className="p-3.5 rounded-2xl bg-emerald-500/[0.03] border border-emerald-500/20 hover:border-emerald-500/30 transition-colors">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[10px] font-bold">
                          3
                        </span>
                        <div>
                          <div className="text-xs font-bold text-emerald-200">It&apos;s Your Turn!</div>
                          <div className="text-[11px] text-slate-400">Called by host (Proceed now)</div>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-medium">
                        3 Tones • Urgent Pulse
                      </span>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handlePreviewSound(3)}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 transition-colors border border-emerald-500/30"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Preview Sound</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePreviewVibration(3)}
                        disabled={!vibrationSupported}
                        className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
                          vibrationSupported
                            ? "bg-white/5 hover:bg-white/10 text-slate-200 border-white/10"
                            : "bg-white/[0.02] text-slate-500 border-white/5 cursor-not-allowed"
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Test Vibration</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Notification Category Preferences */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Notification Categories
                </span>

                <div className="space-y-2">
                  <label className="p-3 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-between cursor-pointer hover:bg-white/[0.04] transition-colors">
                    <div>
                      <div className="text-xs font-semibold text-white">Queue Position Updates</div>
                      <div className="text-[11px] text-slate-400">
                        Proximity alerts when 2, 1, or 0 people are ahead
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={categories.queueProximity}
                      onChange={() => handleToggleCategory("queueProximity")}
                      className="w-4 h-4 rounded text-cyan-500 bg-white/10 border-white/20 focus:ring-cyan-500"
                    />
                  </label>

                  <label className="p-3 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-between cursor-pointer hover:bg-white/[0.04] transition-colors">
                    <div>
                      <div className="text-xs font-semibold text-white">Host Announcements</div>
                      <div className="text-[11px] text-slate-400">
                        Live broadcasts and updates from the event host
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={categories.announcements}
                      onChange={() => handleToggleCategory("announcements")}
                      className="w-4 h-4 rounded text-cyan-500 bg-white/10 border-white/20 focus:ring-cyan-500"
                    />
                  </label>

                  <label className="p-3 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-between cursor-pointer hover:bg-white/[0.04] transition-colors">
                    <div>
                      <div className="text-xs font-semibold text-white">Appointment Reminders</div>
                      <div className="text-[11px] text-slate-400">
                        Scheduled appointment reminders for upcoming booked slots
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={categories.appointmentReminders}
                      onChange={() => handleToggleCategory("appointmentReminders")}
                      className="w-4 h-4 rounded text-cyan-500 bg-white/10 border-white/20 focus:ring-cyan-500"
                    />
                  </label>
                </div>
              </div>

              {/* Delivery Channels Note */}
              <div className="p-3.5 rounded-2xl bg-cyan-950/20 border border-cyan-500/20 flex items-start gap-3">
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div className="text-[11px] text-slate-300 leading-relaxed">
                  <span className="font-bold text-white">Active In-Tab Delivery:</span> Real-time
                  chimes, vibration, banner notifications, and tab title flashing are active in
                  this browser session. Background Web Push notifications will be available in an
                  upcoming update.
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 sm:p-5 border-t border-white/10 bg-[#16132f]/80 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto py-2.5 px-6 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-cyan-950/40 transition-all flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>Done</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

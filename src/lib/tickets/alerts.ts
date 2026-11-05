/**
 * QueueFlow Attendee Real-Time Ticket Status Alerts (Phase 10 — Task 10.1 / REQ-15 & REQ-16)
 *
 * Provides:
 * 1. Web Audio chimes for NEXT_IN_LINE and CALLED status transitions.
 * 2. Device vibration patterns for supported browsers with graceful fallback.
 * 3. Document title alerting with guaranteed restoration on dismissal or unmount.
 * 4. Sound enable/mute preferences with AudioContext unlocking on user interaction.
 * 5. Deduplication across snapshots and reconnects.
 */

// Storage Keys
const AUDIO_PREF_KEY = "queueflow_audio_alerts_enabled";
const ALERT_PREFIX = "qf_alert_";
const DISMISS_PREFIX = "qf_dismiss_";

// Shared AudioContext reference
let sharedAudioContext: AudioContext | null = null;

export function _resetAudioContextForTesting(): void {
  sharedAudioContext = null;
}

function getAudioContext(): AudioContext | null {
  try {
    const globalObj =
      typeof window !== "undefined"
        ? window
        : typeof globalThis !== "undefined"
        ? globalThis
        : null;
    if (!globalObj) return null;

    const AudioContextClass =
      (globalObj as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
      (globalObj as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!sharedAudioContext || sharedAudioContext.state === "closed") {
      sharedAudioContext = new AudioContextClass();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Prime and unlock the AudioContext on user interaction (tap/click).
 * Essential for compliance with modern browser autoplay policies.
 */
export function unlockAudioContext(): AudioContext | null {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {
      // Autoplay unlock may still be pending user gesture
    });
  }
  return ctx;
}

/**
 * Check if audio alerts are enabled by user preference.
 * Defaults to true unless explicitly muted in localStorage.
 */
export function isAudioAlertsEnabled(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    const val = localStorage.getItem(AUDIO_PREF_KEY);
    return val !== "false";
  } catch {
    return true;
  }
}

/**
 * Set user preference for audio alerts.
 */
export function setAudioAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(AUDIO_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Play a gentle 2-tone melodic chime for "NEXT_IN_LINE" (status: NEXT).
 * Informs attendee their turn is approaching without being jarring.
 */
export function playNextInLineChime(): void {
  if (!isAudioAlertsEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const startTime = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    // Tone 1 (D5 ~587Hz) transitioning smoothly to Tone 2 (A5 ~880Hz)
    osc.frequency.setValueAtTime(587.33, startTime);
    osc.frequency.setValueAtTime(587.33, startTime + 0.12);
    osc.frequency.exponentialRampToValueAtTime(880, startTime + 0.16);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.18, startTime + 0.03);
    gain.gain.setValueAtTime(0.18, startTime + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.22, startTime + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.55);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.55);
  } catch {
    // Ignore audio playback errors
  }
}

/**
 * Play an urgent, attention-grabbing chime for "CALLED".
 * 3-tone energetic call pattern repeated twice.
 */
export function playCalledChime(): void {
  if (!isAudioAlertsEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const t0 = ctx.currentTime;

    const playChimeBurst = (burstStart: number) => {
      // Note 1: D5 (587.33 Hz)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(587.33, burstStart);
      gain1.gain.setValueAtTime(0.001, burstStart);
      gain1.gain.exponentialRampToValueAtTime(0.22, burstStart + 0.02);
      gain1.gain.exponentialRampToValueAtTime(0.001, burstStart + 0.11);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(burstStart);
      osc1.stop(burstStart + 0.12);

      // Note 2: A5 (880.00 Hz)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(880, burstStart + 0.12);
      gain2.gain.setValueAtTime(0.001, burstStart + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.25, burstStart + 0.14);
      gain2.gain.exponentialRampToValueAtTime(0.001, burstStart + 0.23);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(burstStart + 0.12);
      osc2.stop(burstStart + 0.24);

      // Note 3: D6 (1174.66 Hz)
      const osc3 = ctx.createOscillator();
      const gain3 = ctx.createGain();
      osc3.type = "sine";
      osc3.frequency.setValueAtTime(1174.66, burstStart + 0.24);
      gain3.gain.setValueAtTime(0.001, burstStart + 0.24);
      gain3.gain.exponentialRampToValueAtTime(0.28, burstStart + 0.26);
      gain3.gain.exponentialRampToValueAtTime(0.001, burstStart + 0.48);
      osc3.connect(gain3);
      gain3.connect(ctx.destination);
      osc3.start(burstStart + 0.24);
      osc3.stop(burstStart + 0.5);
    };

    // Burst 1
    playChimeBurst(t0);
    // Burst 2 (repeated after short gap for attention)
    playChimeBurst(t0 + 0.55);
  } catch {
    // Ignore audio playback errors
  }
}

/**
 * Double-pulse vibration for "NEXT_IN_LINE".
 * Safe feature detection for unsupported platforms.
 */
export function triggerNextVibration(): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate([150, 100, 150]);
    } catch {
      // Ignore vibration errors
    }
  }
}

/**
 * Urgent triple-pulse vibration for "CALLED".
 */
export function triggerCalledVibration(): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate([300, 150, 300, 150, 450]);
    } catch {
      // Ignore vibration errors
    }
  }
}

// Active title interval tracker
let titleAlertInterval: ReturnType<typeof setInterval> | null = null;
let savedOriginalTitle: string | null = null;

/**
 * Flashes browser tab title alternating between alert notification and original title.
 * Returns a cleanup function that cancels the timer and restores the original title.
 */
export function startTitleFlashing(
  type: "NEXT" | "CALLED",
  displayToken?: string
): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  // Clear any active title alert first
  stopTitleFlashing();

  // Save current title if it's not already an alert string
  const currentTitle = document.title;
  if (!currentTitle.startsWith("🚨") && !currentTitle.startsWith("🔔")) {
    savedOriginalTitle = currentTitle || "QueueFlow";
  } else if (!savedOriginalTitle) {
    savedOriginalTitle = "QueueFlow";
  }

  const baseTitle = savedOriginalTitle;
  const tokenStr = displayToken ? ` (${displayToken})` : "";
  const alertTitle =
    type === "CALLED"
      ? `🚨 YOUR TURN${tokenStr}! - QueueFlow`
      : `🔔 UP NEXT${tokenStr}! - QueueFlow`;

  let showingAlert = true;
  document.title = alertTitle;

  titleAlertInterval = setInterval(() => {
    showingAlert = !showingAlert;
    document.title = showingAlert ? alertTitle : baseTitle;
  }, 1000);

  return () => {
    stopTitleFlashing();
  };
}

/**
 * Immediately stops title flashing and restores the saved original title.
 */
export function stopTitleFlashing(): void {
  if (titleAlertInterval) {
    clearInterval(titleAlertInterval);
    titleAlertInterval = null;
  }
  if (typeof document !== "undefined" && savedOriginalTitle) {
    document.title = savedOriginalTitle;
    savedOriginalTitle = null;
  }
}

/**
 * Session storage helpers to deduplicate alerts across component re-renders
 * and reconnects.
 */
export function hasAlertBeenTriggered(ticketId: string, status: "NEXT" | "CALLED"): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(`${ALERT_PREFIX}${ticketId}_${status}`) === "true";
  } catch {
    return false;
  }
}

export function markAlertTriggered(ticketId: string, status: "NEXT" | "CALLED"): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(`${ALERT_PREFIX}${ticketId}_${status}`, "true");
  } catch {
    // Ignore storage errors
  }
}

export function isAlertDismissedByAttendee(ticketId: string, status: "NEXT" | "CALLED"): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(`${DISMISS_PREFIX}${ticketId}_${status}`) === "true";
  } catch {
    return false;
  }
}

export function dismissAlertForAttendee(ticketId: string, status: "NEXT" | "CALLED"): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(`${DISMISS_PREFIX}${ticketId}_${status}`, "true");
  } catch {
    // Ignore storage errors
  }
}

export function clearAlertStateForTicket(ticketId: string): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(`${ALERT_PREFIX}${ticketId}_NEXT`);
    sessionStorage.removeItem(`${ALERT_PREFIX}${ticketId}_CALLED`);
    sessionStorage.removeItem(`${DISMISS_PREFIX}${ticketId}_NEXT`);
    sessionStorage.removeItem(`${DISMISS_PREFIX}${ticketId}_CALLED`);
  } catch {
    // Ignore storage errors
  }
}

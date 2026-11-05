/**
 * QueueFlow Attendee Real-Time Ticket Status & Queue Proximity Alerts (Phase 10 — Tasks 10.1 & 10.2 / REQ-15 & REQ-16)
 *
 * Provides:
 * 1. Web Audio chimes for 3 progressive alert levels (Level 1: Getting Closer, Level 2: Up Next, Level 3: Your Turn).
 * 2. Device vibration patterns for supported browsers with graceful fallback.
 * 3. Document title alerting with guaranteed restoration on dismissal or unmount.
 * 4. Independent sound, vibration, and category preferences with AudioContext unlocking on user interaction.
 * 5. Deduplication across snapshots, reconnects, and remounts.
 * 6. Interactive sound and vibration preview testing.
 */

// Storage Keys
const AUDIO_PREF_KEY = "queueflow_audio_alerts_enabled";
const VIBRATE_PREF_KEY = "queueflow_vibrate_alerts_enabled";
const CATEGORIES_PREF_KEY = "queueflow_notification_categories";
const ALERT_PREFIX = "qf_alert_";
const DISMISS_PREFIX = "qf_dismiss_";
const PROX_ALERT_PREFIX = "qf_prox_alert_";
const PROX_DISMISS_PREFIX = "qf_prox_dismiss_";

export type ProximityTier = 0 | 1 | 2 | 3;
export type ProximityAlertType = "NONE" | "CLOSER" | "NEXT" | "CALLED";

export interface NotificationCategoryPreferences {
  queueProximity: boolean;
  announcements: boolean;
  appointmentReminders: boolean;
}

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
 * Authoritatively resolves proximity tier from wait position and ticket status.
 *
 * Semantics:
 * - Tier 3 (Urgent): status === "CALLED" -> "It's your turn!"
 * - Tier 2 (High): status === "NEXT" OR (status === "WAITING" && peopleAhead <= 1) -> "You're up next!"
 *   (Crucial: 0 people ahead while still WAITING means next to be called, NOT already CALLED)
 * - Tier 1 (Low): status === "WAITING" && peopleAhead === 2 -> "You're getting closer!"
 * - Tier 0 (None): peopleAhead >= 3, or other statuses
 */
export function resolveProximityTier(
  peopleAhead: number | null | undefined,
  status: string | undefined
): {
  tier: ProximityTier;
  alertType: ProximityAlertType;
} {
  // 1. Authoritative CALLED status is strictly Tier 3 (Urgent)
  if (status === "CALLED") {
    return { tier: 3, alertType: "CALLED" };
  }

  // 2. Explicit NEXT status is Tier 2 (High)
  if (status === "NEXT") {
    return { tier: 2, alertType: "NEXT" };
  }

  // 3. Queue wait position resolution for WAITING tickets
  if (status === "WAITING" && typeof peopleAhead === "number") {
    if (peopleAhead <= 1) {
      // 0 or 1 people ahead while still WAITING: Attendee is next in line to be called
      return { tier: 2, alertType: "NEXT" };
    }
    if (peopleAhead === 2) {
      // 2 people ahead: Getting closer
      return { tier: 1, alertType: "CLOSER" };
    }
  }

  return { tier: 0, alertType: "NONE" };
}

/**
 * Audio Preferences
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

export function setAudioAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(AUDIO_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Vibration Preferences & Feature Detection
 */
export function isVibrationSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

export function isVibrationAlertsEnabled(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    const val = localStorage.getItem(VIBRATE_PREF_KEY);
    return val !== "false";
  } catch {
    return true;
  }
}

export function setVibrationAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(VIBRATE_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Notification Category Preferences
 */
export function getNotificationCategoryPreferences(): NotificationCategoryPreferences {
  if (typeof localStorage === "undefined") {
    return { queueProximity: true, announcements: true, appointmentReminders: true };
  }
  try {
    const val = localStorage.getItem(CATEGORIES_PREF_KEY);
    if (!val) return { queueProximity: true, announcements: true, appointmentReminders: true };
    return JSON.parse(val);
  } catch {
    return { queueProximity: true, announcements: true, appointmentReminders: true };
  }
}

export function setNotificationCategoryPreferences(prefs: NotificationCategoryPreferences): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CATEGORIES_PREF_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Audio Synthesizer: Level 1 — Getting Closer (2 people ahead)
 * 1 gentle chime note (D5 ~587Hz) with soft sinusoidal decay.
 */
export function playGettingCloserChime(options?: { force?: boolean }): void {
  if (!options?.force && !isAudioAlertsEnabled()) return;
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
    osc.frequency.setValueAtTime(587.33, startTime); // D5

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.14, startTime + 0.03);
    gain.gain.setValueAtTime(0.14, startTime + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.45);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.45);
  } catch {
    // Ignore audio playback errors
  }
}

/**
 * Audio Synthesizer: Level 2 — Up Next (1 ahead / NEXT)
 * 2 ascending melodic tones (D5 ~587Hz -> A5 ~880Hz).
 */
export function playNextInLineChime(options?: { force?: boolean }): void {
  if (!options?.force && !isAudioAlertsEnabled()) return;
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
 * Audio Synthesizer: Level 3 — Your Turn (CALLED)
 * 3-tone energetic call pattern repeated in 2 bursts.
 */
export function playCalledChime(options?: { force?: boolean }): void {
  if (!options?.force && !isAudioAlertsEnabled()) return;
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

    playChimeBurst(t0);
    playChimeBurst(t0 + 0.55);
  } catch {
    // Ignore audio playback errors
  }
}

/**
 * Vibration: Level 1 — Getting Closer
 * Single short pulse: [100] ms.
 */
export function triggerGettingCloserVibration(options?: { force?: boolean }): boolean {
  if (!options?.force && !isVibrationAlertsEnabled()) return false;
  if (!isVibrationSupported()) return false;
  try {
    navigator.vibrate([100]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Vibration: Level 2 — Up Next
 * Double pulse: [150, 100, 150] ms.
 */
export function triggerNextVibration(options?: { force?: boolean }): boolean {
  if (!options?.force && !isVibrationAlertsEnabled()) return false;
  if (!isVibrationSupported()) return false;
  try {
    navigator.vibrate([150, 100, 150]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Vibration: Level 3 — Your Turn
 * Urgent triple-pulse: [300, 150, 300, 150, 450] ms.
 */
export function triggerCalledVibration(options?: { force?: boolean }): boolean {
  if (!options?.force && !isVibrationAlertsEnabled()) return false;
  if (!isVibrationSupported()) return false;
  try {
    navigator.vibrate([300, 150, 300, 150, 450]);
    return true;
  } catch {
    return false;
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
  type: "CLOSER" | "NEXT" | "CALLED",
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
      : type === "CLOSER"
      ? `🔔 2 AHEAD${tokenStr}! - QueueFlow`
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
 * Proximity Alert Tracking & Deduplication (Session-scoped)
 */
export function hasProximityAlertBeenTriggered(ticketId: string, tier: ProximityTier): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(`${PROX_ALERT_PREFIX}${ticketId}_${tier}`) === "true";
  } catch {
    return false;
  }
}

export function markProximityAlertTriggered(ticketId: string, tier: ProximityTier): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(`${PROX_ALERT_PREFIX}${ticketId}_${tier}`, "true");
  } catch {
    // Ignore storage errors
  }
}

export function isProximityAlertDismissed(ticketId: string, alertType: ProximityAlertType): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(`${PROX_DISMISS_PREFIX}${ticketId}_${alertType}`) === "true";
  } catch {
    return false;
  }
}

export function dismissProximityAlert(ticketId: string, alertType: ProximityAlertType): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(`${PROX_DISMISS_PREFIX}${ticketId}_${alertType}`, "true");
  } catch {
    // Ignore storage errors
  }
}

/**
 * Backward compatibility helpers for Task 10.1 signatures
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
    // Clear Task 10.1 keys
    sessionStorage.removeItem(`${ALERT_PREFIX}${ticketId}_NEXT`);
    sessionStorage.removeItem(`${ALERT_PREFIX}${ticketId}_CALLED`);
    sessionStorage.removeItem(`${DISMISS_PREFIX}${ticketId}_NEXT`);
    sessionStorage.removeItem(`${DISMISS_PREFIX}${ticketId}_CALLED`);

    // Clear Task 10.2 proximity keys
    for (let i = 1; i <= 3; i++) {
      sessionStorage.removeItem(`${PROX_ALERT_PREFIX}${ticketId}_${i}`);
    }
    sessionStorage.removeItem(`${PROX_DISMISS_PREFIX}${ticketId}_CLOSER`);
    sessionStorage.removeItem(`${PROX_DISMISS_PREFIX}${ticketId}_NEXT`);
    sessionStorage.removeItem(`${PROX_DISMISS_PREFIX}${ticketId}_CALLED`);
  } catch {
    // Ignore storage errors
  }
}

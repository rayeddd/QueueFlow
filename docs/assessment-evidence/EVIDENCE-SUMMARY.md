# QueueFlow — Screenshot & Evidence Summary

**Capture Date:** 2026-11-14  
**Web Target:** `http://localhost:3000` (Next.js 16.4.5 dev server; verified **read-only** in Chrome via DevTools MCP)  
**Session State:** Guest Session (`ANONYMOUS` Firebase UID `stmNq1nIIoZ6MdXBTn4KdKFquw23`; zero private emails or secrets exposed)  
**Android Runtime:** Disconnected during this capture pass (`adb devices -l` empty); zero live Android captures added here.

---

## 1. Web Screenshots Captured (`20` Verified PNGs)

### General UI, Discovery, Activity & AI Shell (`web/general-ui/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [home-desktop.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/home-desktop.png) | `1280x800` | `/` Homepage: active ticket banner (`Ticket A1`), hero, AI entry bar, mode/category filters, 8 event cards |
| [home-mobile.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/home-mobile.png) | `390x844` | `/` Mobile-responsive homepage layout + sticky bottom navigation bar (`A1` badge on `Activity`) |
| [events-discovery-desktop.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/events-discovery-desktop.png) | `1280x800` | `/events` Discovery list showing 8 live events (5 `LIVE QUEUE`, 3 `APPOINTMENT`) |
| [events-filtered-appointments.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/events-filtered-appointments.png) | `1280x800` | `/events` Filtered by `Appointments` mode tab (3 matching events shown) |
| [activity-appointments.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/activity-appointments.png) | `1280x800` | `/activity` Appointments tab (`BOOKED` appointment `yyyyy`, `2026-11-19`, `11:00 AM - 11:30 AM (Dhaka time)`) |
| [chat-ai-shell-stub.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/general-ui/chat-ai-shell-stub.png) | `1280x800` | `/chat` Honest evidence of `AI Assistant Shell` Phase 10 stub + Next.js hydration issue badge |

### Datepicker & Appointment Scheduling (`web/datepicker/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [appointment-detail-overview.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/datepicker/appointment-detail-overview.png) | `1280x800` | `/events/demo-phase8-specialist` Mercy Health Specialist Clinic overview (`RECURRING • America/New_York`) |
| [appointment-calendar-slots-desktop.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/datepicker/appointment-calendar-slots-desktop.png) | `1280x800` | Custom Datepicker (`Nov 2026`, past dates disabled, `Nov 16` selected) + 30-min slots & dual timezone conversion (`Dhaka time`) |
| [appointment-calendar-mobile.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/datepicker/appointment-calendar-mobile.png) | `390x844` | Mobile-responsive `AppointmentSlotPicker` calendar, timezone banner, legend (`Selected`, `Available`, `Unavailable`) |
| [appointment-ticket-detail.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/datepicker/appointment-ticket-detail.png) | `1280x800` | `/ticket/BjVqUMfY2Z6St9Z47Fjg/GKIqlf6ZN7Fc8MAbVqiW` Live Sync booked appointment ticket + `INTAKE SUMMARY` snapshot (`REQ-06` + `REQ-14`) |

### Google Maps Integration (`web/maps/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [discovery-map-google-live.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/maps/discovery-map-google-live.png) | `1280x800` | `/events` (Map view) Live dark-themed Google Maps rendering (`Map data ©2026 Google, INEGI`) with `2 venues on map` markers |
| [event-venue-map-google-live.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/maps/event-venue-map-google-live.png) | `1280x800` | `/events/demo-phase8-specialist` `EventVenueMap` live Google Map centered on `Mercy Health Pavilion` with pin & `Get Directions` link |

### Rating & Review System (`web/ratings/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [event-ratings-eligibility-guard.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/ratings/event-ratings-eligibility-guard.png) | `1280x800` | `/events/demo-phase8-specialist` `Ratings & Reviews` section showing completed-ticket eligibility guard for guest users |

### Live Queue, Announcements & Comments (`web/queue/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [live-queue-event-detail.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/queue/live-queue-event-detail.png) | `1280x800` | `/events/8vzYpzAIRuHN6xZp1vlW` Live Queue event overview (`Join Live Queue` CTA) |
| [event-announcements-reactions-and-comments.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/queue/event-announcements-reactions-and-comments.png) | `1280x800` | Real-time Host `Announcements` (`5` Likes / `1` Dislike) + `Discussion` comments auth gate for guests |
| [join-live-queue-form.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/queue/join-live-queue-form.png) | `1280x800` | `/join/8vzYpzAIRuHN6xZp1vlW` Queue join entry form (`Full Name`, `Phone Number`, unsubmitted) |

### Authentication & Access Control (`web/authentication/`)
| File | Viewport | Route / Feature Demonstrated |
| :--- | :--- | :--- |
| [auth-signin-tab.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/authentication/auth-signin-tab.png) | `1280x800` | `/auth` Sign In tab (`Continue as Guest →` option) |
| [auth-create-account-username.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/authentication/auth-create-account-username.png) | `1280x800` | `/auth` Create Account tab showing `Desired Username (Optional, unique)` + `"Saving your guest session"` notice |
| [profile-guest-session.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/authentication/profile-guest-session.png) | `1280x800` | `/profile` Guest Session (`ANONYMOUS`) unified account view (`My Activity`, `Host Hub`, `Create New Event`) |
| [host-hub-routeguard-redirect.png](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/web/authentication/host-hub-routeguard-redirect.png) | `1280x800` | `/host` -> `/auth?redirect=%2Fhost` verified `RouteGuard` redirect protection for unauthenticated/guest visitors |

---

## 2. Technical Evidence (`technical/`)
- [verification-summary.txt](file:///home/rayed/Desktop/QueueFlow/docs/assessment-evidence/technical/verification-summary.txt): Exact command outputs (`npx vitest run tests/api tests/client tests/server tests/mobile` = 63 files / 1,234 tests passed; `npx tsc --noEmit` web + mobile exit 0; `npm run lint` 0 errors; ADB offline check).

---

## 3. Captures Unavailable / Not Captured in Read-Only Session
- **Web Notification Preferences Modal (`NotificationPreferences.tsx`)**: Not accessible in the guest `/profile` view or on the scheduled `APPOINTMENT` ticket without joining a live queue or signing into a registered account (prohibited by read-only constraint).
- **Host Creation / Host Dashboard UI (`/host/new`, `/host/[eventId]`)**: Guarded by `RouteGuard` + verified-host enforcement (`emailVerified && phoneVerified`), redirecting guest sessions to `/auth?redirect=%2Fhost`.
- **Android Emulator (`mobile/`)**: No device attached to `adb devices -l` during this verification session (historical Stage 3E Android artifacts exist from earlier development turns, outside this live capture pass).
- **Web Browser Video Recordings (Browser Subagent Artifacts):** Saved externally at `recording.mp4` and `recording_2.mp4` inside the browser subagent artifact directory.

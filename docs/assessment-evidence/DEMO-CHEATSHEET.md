# QueueFlow — Live Assessment Demo Cheat Sheet (1-Page Presenter Guide)

> **CRITICAL URL RULE:** Always open **`http://localhost:3000`** in Chrome — do **NOT** use `http://127.0.0.1:3000` in dev mode (Next.js 16 dev blocks `127.0.0.1` cross-origin font/HMR assets with `403`, leaving event cards stuck on loading skeletons).

---

## Pre-Demo 60-Second Check
1. Start Next.js server (`npm run dev` on port `3000`) and open `http://localhost:3000` in Chrome.
2. Verify homepage renders active ticket banner + `"Explore Places & Queues (8)"`.
3. Optionally have DevTools mobile device toolbar ready (`390x844`) to show responsive design + mobile bottom nav.
4. Keep two windows or tabs handy if demonstrating **Host Dashboard** (`/host`) alongside **Attendee View** (`/`), or sign in beforehand with your verified host account before navigating to `/host` or `/host/new`.

---

## 5-Minute Recommended Click-Through Order

1. **Homepage & AI Search Entry (`/`)**
   - Show the dark Tailwind v4 UI (`Plus Jakarta Sans`), active ticket alert bar, Framer Motion card entrance, mode pills (`All Modes`, `Walk-In Queues`, `Appointments`), and category filters.
   - Toggle Chrome DevTools to mobile (`390x844`) to show single-column responsiveness and the bottom nav (`Discover`, `Activity`, `Host Hub`, `Profile`).

2. **Discovery List, Cursor Pagination Architecture & Live Google Maps (`/events`)**
   - Click `Appointments` filter tab to narrow the 8 seeded events down to 3 appointment services, then reset to `All Modes`.
   - Click **Map** (`DiscoveryMap`) in the top-right toggle: point out the live dark-themed Google Map with `2 venues on map` pins (`America/New_York` + `Asia/Dhaka`), zoom controls, and list fallback banner.
   - Mention REST API cursor pagination (`GET /api/v1/events?limit=12&cursor=...`) + Zod validation.

3. **Custom Datepicker, Slots, Timezones & Venue Map (`/events/demo-phase8-specialist` — *Mercy Health Specialist Clinic*)**
   - **Datepicker (`AppointmentSlotPicker`):** Click `Next month` -> show Dec 1–14 available vs Dec 15–31 disabled (`"Booking only opens 30 days in advance"`). Return to Nov 2026 -> point out past dates disabled (Nov 1–13). Click **Nov 16**, select **10:00 AM – 10:30 AM**, and highlight dual timezone conversion (`America/New_York` + local `Asia/Dhaka`). Show intake questionnaire fields below (do not submit unless creating a test booking).
   - **Google Maps Venue (`EventVenueMap`):** Scroll to *Venue & Location* (`Mercy Health Pavilion`) + `Get Directions` Google Maps link.
   - **Ratings Guard (`EventRatingSection`):** Show verified completed-ticket eligibility gate (`Completed ticket required to rate`).

4. **Live Queue, Host Announcements (Like/Dislike), Comments & Join Flow (`/events/8vzYpzAIRuHN6xZp1vlW` — *E2E Walk-in Clinic*)**
   - Scroll to **Announcements** (`Host` badge, broadcast text, live `ThumbsUp` / `ThumbsDown` reaction counts `5` / `1`) and **Discussion** (Firestore `onSnapshot` real-time comments, registered-user post gate).
   - Click **Join Live Queue** -> show `/join/8vzYpzAIRuHN6xZp1vlW` instant guest join screen (`Full Name`, optional `Phone Number`).

5. **Activity, Booked Ticket & Intake Snapshot (`/activity` -> `/ticket/BjVqUMfY2Z6St9Z47Fjg/GKIqlf6ZN7Fc8MAbVqiW`)**
   - Open `/activity` -> `Appointments` tab -> click `View Details` on `yyyyy` to show real-time `Live Sync` ticket detail (`YOUR APPOINTMENT IS BOOKED`), dual timezone info, `INTAKE SUMMARY` snapshot (`REQ-06`), and `Reschedule Appointment` / `Cancel Reservation` controls.

6. **Auth, Username Uniqueness & Access Control (`/auth`, `/profile`, `/host`)**
   - Open `/auth` -> click `Create Account` to show live optional unique `@username` claim (`REQ-04`) + automatic anonymous-to-registered session linking (`REQ-11`).
   - Show `/profile` Guest Session (`ANONYMOUS` UID) vs Host Hub redirect guard (`/host` -> `/auth?redirect=%2Fhost`).

---

## What NOT to Open or Misrepresent
- **Do NOT use `/chat` as a working LLM demo:** `/chat` (`AI Assistant Shell`) currently displays an explicit Phase 10 placeholder response and shows a minor SSR timestamp hydration warning (`1 Issue`) in dev mode.
- **Do NOT claim Sass/SCSS or GraphQL:** Styling uses **Tailwind CSS v4** (`@tailwindcss/turbopack` / `@tailwindcss/vite`), not Sass; APIs use **tRPC v11 + REST `/api/v1/events`**, not GraphQL.
- **Do NOT claim live YouTube embeds, TensorFlow.js ML, or Crystal Reports:** Those three course items are unimplemented (`REQ-09`, `REQ-12`, `REQ-20` blocked on `BLK-01`).
- **Avoid claiming live rating submissions unless using a `COMPLETED` ticket under a registered/owner account** (guest users cleanly see the anti-spam eligibility guard).

---

## Crisp Honest Answers for Likely Evaluator Questions
| Question | Honest Architecture Answer |
| :--- | :--- |
| **"Where is tRPC vs REST?"** | Internal/typed mutations and queries run through **tRPC v11** (`/api/trpc` across 7 domain routers: `events`, `tickets`, `users`, `ratings`, `comments`, `announcements`, `notifications`). Public paginated event discovery uses REST **`/api/v1/events`** (`GET`, cursor pagination). GraphQL is not used. |
| **"How are queues real-time without WebSocket servers?"** | Writes go through transactional tRPC endpoints using **Firebase Admin SDK**; clients subscribe read-only via Firestore **`onSnapshot`** listeners locked down by `firestore.rules` (tickets PII restricted to owner UID or event host). |
| **"Why custom Datepicker instead of `react-datepicker`?"** | Built a custom dark-themed Tailwind month calendar (`AppointmentSlotPicker`) tailored for dual event/device IANA timezone conversion (`America/New_York` -> `Asia/Dhaka`), 30-day advance windows, and live slot occupancy locking. |
| **"Why is Sass absent / only Tailwind?"** | Both Next.js 16 and Vite Capacitor apps standardize on Tailwind CSS v4 (`@tailwindcss/turbopack` and `@tailwindcss/vite`) matching `docs/UIUX/DESIGN-SYSTEM.md`. |
| **"What is Android mobile status?"** | Companion **Capacitor 8 + React 19** app exists in `mobile/` (`npm run typecheck` passes, 12 mocked suites / 318 tests pass, native FCM deep-linking and permission fallbacks implemented); live emulator was offline during final capture pass. |
| **"What happened to YouTube / ML / Crystal Reports / AI?"** | Prioritized core multi-tenant Queue & Appointment engine, security rules, Maps, Ratings, and Web+Android Push first; `REQ-09` (YouTube UI), `REQ-12` (TensorFlow.js), `REQ-23` (AI backend), and `REQ-20` (Crystal Reports, `BLK-01`) remain unimplemented/blocked and are scoped as future phases. |

# QueueFlow Implementation Roadmap

This document is the single source of truth for implementation progress and what comes next.

## Status Conventions
* `[ ]` Not started.
* `[~]` In progress.
* `[x]` Completed and verified.
* `[!]` Blocked.
* `[?]` Requires a product or technical decision.

---

## Phase 0 — Repository and project governance
* [x] **0.1** Verify the initial scaffold, Git history, branch, and working tree.
  * *Status*: `[x]`
  * *Deliverable*: Confirmed Git state and dependency security remediation.
  * *Acceptance*: Next.js foundation and Firebase initialization committed. Dependency vulnerabilities audited: production dependencies remediated (0 prod vulnerabilities via @grpc/grpc-js v1.14.6 override), while development-only advisory (braces@3.0.3 via eslint-config-next@16.4.0) remains tracked pending upstream patch; npm install-scripts approvals configured; lint and build passing.
* [x] **0.2** Confirm existing documentation and generated ERD artifacts are preserved.
  * *Status*: `[x]`
  * *Deliverable*: Architecture, data model, requirements, and ERD files located.
  * *Acceptance*: All expected documents and `database/erd/` diagrams exist.
* [x] **0.3** Check `.gitignore`, environment-variable handling, package scripts, and agent instructions.
  * *Status*: `[x]`
  * *Deliverable*: Agent instructions updated.
  * *Acceptance*: Required workflow rules are appended to `AGENTS.md`.
* [x] **0.4** Establish the roadmap and completion-evidence conventions.
  * *Status*: `[x]`
  * *Deliverable*: `docs/IMPLEMENTATION_ROADMAP.md` created.
  * *Acceptance*: Roadmap matches instructions and utilizes the correct status tracking.
* [x] **0.5** Identify the immediate next action from the actual Git state.
  * *Status*: `[x]`
  * *Deliverable*: Next task identified.
  * *Acceptance*: Clear next step recommended based on actual dependencies.

## Phase 1 — Architecture, data model, and design readiness
* [x] **1.1** Verify the architecture document against the actual code.
  * *Status*: `[x]`
  * *Deliverable*: Architecture specification reconciled with data model and implementation.
  * *Acceptance*: Scaffold in `src/` verified against Next.js 16 App Router and tRPC specifications. Confirmed server-only boundaries, tRPC context, and auth/authorization middleware. Reconciled `docs/architecture.md` with authoritative Data Model Specification and `firestore.rules` (Firebase Admin SDK path to `src/lib/firebase/admin.ts`, Admin SDK security rule bypass boundary, `hostUserId` authorization, `attendee.userId` ticket ownership, session-scoped queue state, deterministic session slots `sessions/{sessionId}/slots/{slotId}`, indexed aggregate count queries, and verified Firestore security rules). Development-only advisory (`braces@3.0.3`) tracked under Task 0.1 / `[?] SEC-01` without blocking architecture alignment.
* [x] **1.2** Review the existing ERD against the Firestore data model.
  * *Status*: `[x]`
  * *Reqs*: REQ-01
  * *Deliverable*: ERD consistency review and Draw.io logical diagram reconciliation.
  * *Acceptance*: Reconciled `database/erd/queueflow-erd.drawio` against `docs/data-model.md`, `docs/architecture.md`, and REQ-04. Added `username: string (UK)` and `phoneNumber: string (opt)` to `USER` entity (maintaining physical `/usernames` registry as a NoSQL uniqueness implementation detail omitted from the logical model). Added `SLOT` entity dependent on `SESSION` (`slotId`, `sessionId`, `startTime`, `endTime`, `capacity`, `currentOccupancy`) with `SESSION 1:N SLOT` and `SLOT 1:N TICKET (opt)` relationships. Validated XML syntax and orthogonal connector routing. Documented environment export limitation BLK-02 for binary PDF re-export.
* [ ] **1.3** Review collection structure, document IDs, relationships, indexes, validation, and data lifecycle.
  * *Status*: `[ ]`
  * *Deliverable*: Firestore plan verified.
  * *Acceptance*: Documented fields and physical nesting logic align with NoSQL constraints.
* [x] **1.4** Confirm approved UI/UX documentation and design tokens are available.
  * *Status*: `[x]`
  * *Deliverable*: Design specification review and brand asset foundation.
  * *Acceptance*: Confirmed `docs/UIUX/` style guides and implemented official Phase Nodes logo, SVG icon, and multi-resolution favicon suite.
* [x] **1.5** Record unresolved product decisions without inventing answers.
  * *Status*: `[x]`
  * *Deliverable*: Documented blockers/decisions.
  * *Acceptance*: Explicitly listed in the decision register.

## Phase 2 — Firebase foundation and security
* [x] **2.1** Client Firebase initialization and configuration setup.
  * *Status*: `[x]`
  * *Deliverable*: `firebase.js` or equivalent setup.
  * *Acceptance*: Code exists and passes static lint and TypeScript checks.
* [x] **2.2** Server-only Firebase Admin initialization setup.
  * *Status*: `[x]`
  * *Deliverable*: `firebaseAdmin.js` or equivalent setup.
  * *Acceptance*: Code exists and passes static lint and TypeScript checks.
* [x] **2.3** Authentication token verification logic.
  * *Status*: `[x]`
  * *Deliverable*: Token decoding/verification code.
  * *Acceptance*: Logic exists and passes static checks.
* [~] **2.4** Environment-variable documentation and secret handling.
  * *Status*: `[~]` *(R4-A updated `.env.example` with optional `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` and `NEXT_PUBLIC_FIREBASE_VAPID_KEY`; startup parsing remains unverified under 2.4)*
  * *Deliverable*: Env configuration template and loading validation.
  * *Acceptance*: `.env.example` documents required keys, and the application safely parses them at startup.
* [x] **2.5** Firestore security rules and indexes definition.
  * *Status*: `[x]` *(Note: Phase `R4-A` added `__name__ DESCENDING` to the all-categories `events` index in `firestore.indexes.json` locally; live Firebase deployment of updated index remains pending `Phase R5`)*
  * *Deliverable*: `firestore.rules` and `firestore.indexes.json` deployed.
  * *Acceptance*: Security rules define event-scoped authorization, ticket PII protection, and hybrid comment access. Rules compiled with 0 errors and deployed alongside composite indexes to Firebase project `queueflow-6e2cb` via Firebase CLI. Admin SDK database access verified.
* [ ] **2.6** Event-scoped host authorization enforcement.
  * *Status*: `[ ]`
  * *Deliverable*: Server-side validation logic.
  * *Acceptance*: A user who does not host an event cannot execute its protected host mutations.
* [ ] **2.7** Guest/anonymous access boundaries.
  * *Status*: `[ ]`
  * *Deliverable*: Guest permissions logic.
  * *Acceptance*: Anonymous accounts can read public data and write to their own tickets.
* [ ] **2.8** Emulator or equivalent security-test strategy setup.
  * *Status*: `[ ]`
  * *Deliverable*: Local test environment.
  * *Acceptance*: Firestore and Auth emulators can be started locally for testing.
* [ ] **2.9** Security integration testing and validation.
  * *Status*: `[ ]`
  * *Deliverable*: Test results.
  * *Acceptance*: Tests confirm rules reject unauthorized document reads/writes against a real or emulated project.

## Phase 3 — Application shell and design system
* [x] **3.1** Global layout, typography, colors, theme, responsive behavior, and reusable components.
  * *Status*: `[x]` *(Tailwind CSS v4 active across Web & Mobile)*
  * *Reqs*: REQ-16
  * *Deliverable*: Root layout and Tailwind configuration.
  * *Acceptance*: Layout shell renders using the approved Next.js structure and CSS framework.
* [~] **3.2** Navigation, loading states, empty states, error states, and accessible interactions.
  * *Status*: `[~]` *(Implemented locally incl. root Web/Mobile error boundaries and `R4-D` Explore polish; live `Phase R5` verification open)*
  * *Deliverable*: Shared UI components.
  * *Acceptance*: Navigational elements and loading fallbacks are visible and screen-reader accessible.
* [x] **3.3** Approved dark-mode-first visual style.
  * *Status*: `[x]`
  * *Deliverable*: Global theming.
  * *Acceptance*: Design visually matches the indigo/cyan, glassmorphism UI/UX specification.
* [~] **3.4** Performance and reduced-motion considerations.
  * *Status*: `[~]` *(Web `framer-motion` + `reducedMotion="user"` verified in `Stage 3F.1`; Mobile `framer-motion` parity deferred to `Phase R6`)*
  * *Reqs*: REQ-15
  * *Deliverable*: Framer Motion setup.
  * *Acceptance*: Interface animations run smoothly and respect the user's `prefers-reduced-motion` OS setting.
* [x] **3.5** Preserve approved UI/UX decisions.
  * *Status*: `[x]`
  * *Deliverable*: Design review.
  * *Acceptance*: Frontend implementation strictly implements existing UI decisions without unapproved deviations.

## Phase 4 — Authentication and user profiles
* [x] **4.1** Sign-in and sign-out functionality.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-11
  * *Deliverable*: Authentication UI and hooks.
  * *Acceptance*: A user can successfully log in and log out, updating their visible authentication state.
  * *Evidence*: Created `AuthProvider` and `useAuth` hook in `src/lib/auth/AuthContext.tsx` integrated in `src/app/layout.tsx`. Supports standard Firebase Email/Password authentication (`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signOut`, `updateProfile`, `sendEmailVerification`). Implemented anonymous account conversion via `linkWithCredential` and `EmailAuthProvider.credential`, preserving existing Firebase UIDs so tickets and hosted events retain ownership seamlessly; credential collisions (`auth/email-already-in-use`) are handled safely without discarding or mutating the guest session. Built dedicated `/auth` route (`src/app/auth/AuthClient.tsx`) with dark-theme tabbed interface (Sign In vs Create Account), inline validation, collision warnings, and "Continue as Guest" fallback. Updated `/profile` (`src/app/profile/ProfileClient.tsx`) to display real-time authentication badges ("Verified" vs "Anonymous", email verification status with "Send Verification Link" button), user details, and prominent "Sign Out" button. Preserves guest-first browsing, joining, and appointment booking. Verified by 17 unit and component tests in `tests/client/auth.test.tsx` (459/459 full suite passing, clean TypeScript check, clean lint, clean production build).
* [x] **4.2** Firebase session handling.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-11
  * *Deliverable*: Cookie/Token persistence.
  * *Acceptance*: Authenticated state survives a hard browser refresh.
  * *Evidence*: Implemented token-based session persistence via Firebase Web SDK's standard browser persistence (`browserLocalPersistence` in IndexedDB/localStorage). On application mount and hard browser refresh, `AuthProvider` (`src/lib/auth/AuthContext.tsx`) initializes with `auth.currentUser`, and `onAuthStateChanged` restores the session asynchronously via `syncAuthState()` without logging out or losing identity. Client-to-server tRPC communication dynamically injects the valid ID token via `await user.getIdToken()` in `src/lib/trpc/client.ts`, which automatically refreshes expired tokens. The server extracts the bearer token and authoritatively verifies it via `adminAuth.verifyIdToken()` in `src/server/auth/verify-id-token.ts`, populating `ctx.user`. Unauthenticated calls are rejected with `UNAUTHORIZED` by `protectedProcedure` in `src/server/trpc/trpc.ts`. Verified by unit and integration tests in `tests/client/auth.test.tsx` and server procedure tests in `tests/server/trpc/routers/users.test.ts`.
* [x] **4.3** Email verification.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-05
  * *Deliverable*: Email verification trigger and gate.
  * *Acceptance*: Users receive a verification email and their status updates once confirmed.
  * *Evidence*: Extended `AuthContext` with `reloadUser` invoking Firebase `currentUser.reload()` and propagating updated `emailVerified` claims reactively without requiring logout/login. Implemented safe resend flow on `/profile` with a 60-second cooldown timer, active countdown, disabled button states, and friendly alert feedback. Added manual "Check Status" button with loading spinner and automated window-focus/document-visibility status refresh. Enhanced `RouteGuard` with opt-in `requireVerifiedEmail` prop and accessible dark-theme unverified fallback screen (`RouteGuardUnverifiedFallback`). Exposed `emailVerified` claim on `verifyIdToken`, added `verifiedProcedure` middleware and `requireVerifiedEmail` authorization helper in `src/server/trpc/trpc.ts`, and implemented `users.getVerificationStatus` query for authoritative Admin SDK verification checks. Preserves guest queue and appointment operations without email blocks. Verified by 21 automated unit and integration tests in `tests/client/email-verification.test.tsx` (567/567 full test suite passing, clean TypeScript check, clean lint, clean git diff check).
* [x] **4.4** Phone OTP verification for registered hosts.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-05
  * *Deliverable*: Phone auth integration and host creation gate.
  * *Evidence*: Implemented phone verification flow for registered hosts using Firebase Phone Authentication (`linkWithPhoneNumber`, `RecaptchaVerifier`, and `ConfirmationResult.confirm()`), linking the phone credential to the existing Firebase account without account switching or UID disruption. Added `linkUserPhone` and `confirmPhoneOtp` to `AuthContext` with detailed Firebase Auth error mappings (`auth/invalid-phone-number`, `auth/missing-phone-number`, `auth/invalid-verification-code`, `auth/code-expired`, `auth/credential-already-in-use`, `auth/quota-exceeded`, `auth/captcha-check-failed`). Integrated phone verification controls and feedback in `/profile` (`ProfileClient.tsx`) with invisible reCAPTCHA, E.164 phone formatting and validation, 60-second resend cooldown timer, 6-digit OTP code entry, status badges, and dismissible alerts. Implemented authoritative server-side phone verification in `src/server/trpc/trpc.ts` (`requireVerifiedPhone`, `requireVerifiedHost`, `verifiedHostProcedure`), extracting phone claims strictly from verified Firebase ID tokens and `adminAuth.getUser(uid)` via `users.getVerificationStatus` (hardened to fail closed without falling back to stale token claims on Admin SDK lookup failure). Enforced Option A host creation policy on `events.create` (resolving DEC-10) and client-side `/host/new` `<RouteGuard requireVerifiedHost>` while strictly preserving existing host dashboard ownership access (`/host`, `/host/[eventId]`) and anonymous attendee queue/appointment access. Verified by 28 focused unit and integration tests in `tests/client/phone-verification.test.tsx` (604/604 full test suite passing across 32 test files, clean TypeScript check, clean lint, clean git diff check; manual live Firebase SMS exchange with project owner test number remains BLOCKED in network-isolated sandbox environments).
* [x] **4.5** Appropriate anonymous authentication for guests.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-11
  * *Deliverable*: Guest login flow.
  * *Acceptance*: Navigating to a `/join/[eventId]` link without an account assigns a valid Firebase anonymous UID.
  * *Evidence*: Navigating to `/join/[eventId]` without an active account assigns a valid Firebase anonymous UID directly in `src/app/join/[eventId]/JoinQueueClient.tsx` (`if (!auth.currentUser) await signInAnonymously(auth)`), while root `AuthProvider` (`src/lib/auth/AuthContext.tsx`) automatically provisions an anonymous session on initial load via `syncAuthState()`. Anonymous users are permitted to browse public events (`/events`, `/events/[eventId]`), join queues (`tickets.joinQueue`), book appointment slots (`tickets.bookAppointment`), view attendee tickets (`/ticket/[eventId]/[ticketId]`), and store ticket pointers locally (`src/lib/tickets/storage.ts`). Anonymous users are strictly barred from host operations (`/host`, `/host/new`, `/host/[eventId]` protected by `RouteGuard`), profile management (`users.getProfile` and `users.updateProfile` reject anonymous users with `FORBIDDEN`), and verification requests. Account conversion via `linkWithCredential` preserves the anonymous UID and all guest-owned tickets. Verified by 28 tests in `tests/client/intake-attendee.test.tsx`, 17 tests in `tests/client/auth.test.tsx`, and 19 tests in `tests/client/route-guard.test.tsx`.
* [x] **4.6** Real-time unique-username validation and race-condition handling.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-04
  * *Deliverable*: Username registration logic.
  * *Acceptance*: Two users attempting to claim the same username concurrently results in one failure and one success.
  * *Evidence*: Established server-authoritative uniqueness registry at `/usernames/{normalizedUsername}` storing `{ uid, createdAt }` with direct client access blocked per `firestore.rules`. Normalization and validation utilities implemented in `src/lib/auth/username.ts` enforcing 3–30 characters, alphanumeric formatting with internal hyphens and underscores, and reserved system identifier protection. Implemented `users.checkUsernameAvailability` public tRPC procedure for real-time format checking, reserved keyword filtering, and availability checking. Implemented `users.claimUsername` protected procedure using atomic Firestore transactions (`adminFirestore.runTransaction`) guaranteeing race-condition safety (concurrent requests result in exactly one success and subsequent callers receiving 409 `CONFLICT`). Automatically frees previous username handle upon updating. Integrated into registration (`AuthClient.tsx`) with debounced inline status badges and into profile view & edit (`ProfileClient.tsx`) with handle display and edit validation. Verified by 12 tests in `tests/server/trpc/routers/users.test.ts` (including concurrent claim race-condition test), 14 tests in `tests/client/username-verification.test.tsx`, and full 649 passing tests across 34 test suites.
* [x] **4.7** Profile data, validation, protected routes, and authentication tests.
  * *Status*: `[x]` Complete (Stages 1–5 complete: Stage 1 authoritative profile schema & backend procedures; Stage 2 reusable authentication RouteGuard; Stage 3 Host Hub & Create Event auth migration; Stage 4 Host Dashboard auth & ownership verification; Stage 5 Attendee Profile experience, validation & backend integration).
  * *Deliverable*: Route guards, authoritative profile storage, and profile management UI.
  * *Acceptance*: Unauthenticated users attempting to access host dashboards are redirected to login.
  * *Evidence (Stage 1)*: Authoritative profile schema (`profile-schema.ts`) and Admin SDK backend router (`src/server/trpc/routers/users.ts`) exposing `users.getProfile` and `users.updateProfile`. Direct client Firestore writes blocked per `firestore.rules`. Enforces safe fallback defaults for existing users and trims inputs. Verified by 14 tests in `tests/server/trpc/routers/users.test.ts`. See DEC-11.
  * *Evidence (Stage 2)*: Reusable client authentication guard in `src/components/auth/RouteGuard.tsx` with pure decision evaluator `evaluateRouteGuard`, path sanitizer `sanitizeInternalRedirect` (blocking protocol-relative and scheme-injection attacks), and canonical redirect generator `getAuthRedirectUrl`. Prevents flash of protected content with dark-theme loading fallback. Verified by 19 tests in `tests/client/route-guard.test.tsx`.
  * *Evidence (Stage 3)*: Protected Host Hub (`/host`) and Create Event (`/host/new`) routes with `<RouteGuard>`. Removed redundant local `onAuthStateChanged` listeners. Pre-filled authoritative host display name in `CreateEventClient.tsx` via `users.getProfile` resolving DEC-11. Verified by 21 tests in `tests/client/host-guard-profile.test.tsx` and 22 tests in `tests/client/create-event.test.tsx`.
  * *Evidence (Stage 4)*: Migrated Host Dashboard (`/host/[eventId]`) to `<RouteGuard redirectTo={`/host/${eventId}`}>`. Enforces event-level ownership check (`isHost = user.uid === event.hostUserId`) with dedicated 403 Forbidden screen. All server host mutations verified via `ctx.user.uid === event.hostUserId`. Verified by 16 tests in `tests/client/host-dashboard-guard-ownership.test.tsx`.
  * *Evidence (Stage 5)*: Built comprehensive attendee profile management in `src/app/profile/ProfileClient.tsx`. Connects to authoritative `users.getProfile` and `users.updateProfile` tRPC procedures with client-side Zod validation (`validateProfileInput`). Supports view and edit modes for display name and phone number, inline validation, server error alerts, dismissible success notifications, and guest upgrade callouts. Preserves single unified account model. Verified by 17 unit and component tests in `tests/client/profile.test.tsx` (546/546 full test suite passing, clean TypeScript check, clean lint, clean HTTP runtime check; interactive browser verification remains outstanding).

## Phase 5 — Event creation and host management
* [x] **5.1** Event creation and editing.
  * *Status*: `[x]` Complete (Creation and editing implemented and verified).
  * *Deliverable*: Host event forms.
  * *Acceptance*: A host can save a new event to Firestore and update its details with authoritative server-side ownership verification (`hostUserId === ctx.user.uid`), permanent operating mode immutability (DEC-12), and immutable intake question schemas (DEC-13).
  * *Evidence (creation)*: `events.create` protected tRPC mutation (`src/server/trpc/routers/events.ts`) writes via Admin SDK with `hostUserId` derived from the verified ID token; form at `/host/new` linked from `/events`. Supports host selection of fixed operating mode: `LIVE_QUEUE` (with default queue config) or `APPOINTMENT` (with canonical operating days/hours in `schedule.rules` and `defaultApptConfig`). Comprehensive Vitest tests (24 server tests, 5 client tests) covering authorization, validation, schedule generation, and strict single-mode isolation; typecheck, lint, and production build pass cleanly. See DEC-09, DEC-10, DEC-11, DEC-12.
  * *Evidence (editing)*: Authoritative server-side procedures `events.getForEdit` and `events.update` in `src/server/trpc/routers/events.ts` protected by `protectedProcedure`; verifies caller owns the event (`existing.hostUserId === ctx.user.uid`), throwing `NOT_FOUND` if missing or `FORBIDDEN` if unauthorized; enforces mode immutability per DEC-12; validates title (1–120 chars), description (1–2000 chars), category, location (placeName, address, atomic finite lat/lng pair), timezone, default service time (1–120 mins) for live queues, and operating days/hours/slot configuration for appointments; updates Firestore document and records `updatedAt = FieldValue.serverTimestamp()`; created responsive mobile-first edit UI at `/host/[eventId]/edit` (`EditEventClient.tsx` guarded by `RouteGuard requireAuth`) displaying fixed mode indicator, locked custom intake schema notice (DEC-13), interactive `LocationPickerMap`, and real-time form feedback; added "Edit" CTA to `HostHubClient` event cards and "Edit Event" CTA to `HostDashboardClient` header; covered by 10 server tests in `tests/server/trpc/routers/events.test.ts` (68/68 passing) and 9 client tests in `tests/client/edit-event.test.tsx` (9/9 passing, 623/623 full test suite passing); full typecheck, lint, and browser E2E verification pass cleanly. See DEC-12, DEC-13.
* [x] **5.2** Event categories, descriptions, location, images, and operating details.
  * *Status*: `[x]` Complete
  * *Deliverable*: Event schema fields.
  * *Acceptance*: Form inputs correctly map to the data model fields.
  * *Evidence*: All event schema fields are fully mapped, validated, and persisted across both event creation (`/host/new`, `CreateEventClient.tsx`) and event editing (`/host/[eventId]/edit`, `EditEventClient.tsx`). Handled fields include event title (1–120 chars), description (1–2000 chars), category (`EVENT_CATEGORIES`: CLINIC, RETAIL, OFFICE, EDUCATION, EVENT, OTHER), venue/place name, optional street address, geographic lat/lng coordinates (6.2 / `LocationPickerMap`), timezone selection, operating mode selection with schedule rules and default configs (5.1 / `appointmentConfig`, `defaultQueueConfig`), custom intake schemas (5.3), and cover image URLs (5.5 / `EventImageUploader`). Verified by comprehensive unit and router test suites across `events.test.ts`, `create-event.test.tsx`, `edit-event.test.tsx`, and `event-image-upload.test.tsx`.
* [x] **5.3** Custom intake questions with text fields and dropdowns.
  * *Status*: `[x]` Complete (Stages 1–5 complete: Stage 1 canonical intake schema & event creation persistence; Stage 2 authoritative server-side response validation & immutable ticket snapshots; Stage 3 host form builder UI with live preview; Stage 4 attendee questionnaire UI with inline validation; Stage 5 intake response snapshot presentation on attendee ticket detail and host event dashboard with strict access-control audit and schema-loading error hardening).
  * *Reqs*: REQ-06
  * *Deliverable*: Form builder UI, validated intake schema, attendee form completion, and response display.
  * *Acceptance*: Hosts can append custom text and dropdown fields to their event's intake requirements; attendees complete these fields when joining a queue or booking an appointment; immutable response snapshots are securely presented on the attendee's ticket and host dashboard.
  * *Evidence (Stage 1)*: Shared intake schema and validator in `src/lib/events/intake.ts` supporting `TEXT` and `DROPDOWN` with stable IDs, max 10 questions per event, max 10 options per dropdown (min 2), unique options, and max 120 char labels; `events.create` in `src/server/trpc/routers/events.ts` accepts and validates `intakeSchema` for both `LIVE_QUEUE` and `APPOINTMENT` modes, defaulting to `[]`; REST endpoint `GET /api/v1/events/[eventId]` exposes `intakeSchema` with legacy fallback to `[]`; 40 tests in `tests/server/trpc/routers/events.test.ts` and 7 tests in `tests/api/v1/events/[eventId]/route.test.ts` passing. See DEC-13.
  * *Evidence (Stage 2)*: Server-side validation and snapshot helper `validateAndSnapshotIntakeResponses` in `src/lib/events/intake.ts`; integrated in `tickets.joinQueue` and `tickets.bookAppointment` mutations inside transactions against authoritative `eventData.intakeSchema`; rejects missing required fields, whitespace-only answers, unknown question IDs, duplicate response IDs, invalid dropdown options, text >500 chars, and malformed structures before any writes occur; persists immutable `intakeResponses` snapshots (`questionId`, `questionLabel`, `type`, `answer`, `options?`) on tickets; `tickets.rescheduleAppointment` carries forward original snapshots to new tickets while preserving the old ticket's snapshots; `getTicket` and `listEventAppointments` expose snapshots; 12 new tests in `tests/server/trpc/routers/tickets.test.ts`, 11 new tests in `tests/server/trpc/routers/tickets.appointment.test.ts`, and 2 new tests in `tests/server/trpc/routers/tickets.appointment-cancel-reschedule.test.ts` passing. See DEC-13.
  * *Evidence (Stage 3)*: Built optional, accessible **Intake Questions** section in `src/app/host/new/CreateEventClient.tsx`; supports adding up to 10 questions, editing labels (1–120 trimmed chars), switching between `TEXT` and `DROPDOWN` (clearing options on `TEXT` and initializing 2 sensible defaults on `DROPDOWN`), toggling `required`, managing dropdown options (2–10 options, 1–60 trimmed chars, unique check), removing questions, reordering questions via up/down controls, and rendering a live Attendee Form Preview; immutable question IDs via `generateQuestionId()`; client-side inline validation with real-time error pills prevents form submission (`canSubmit`) on invalid questions or options; submits sanitized `intakeSchema` uniformly across both `LIVE_QUEUE` and `APPOINTMENT` event modes; 12 new tests in `tests/client/create-event.test.tsx` (17/17 passing, 338/338 full test suite pass); typecheck, lint, and production build pass. See DEC-13.
  * *Evidence (Stage 4)*: Created reusable `IntakeQuestionnaire` component in `src/components/intake/IntakeQuestionnaire.tsx` with pure client validation (`validateAttendeeIntake`) and response formatting (`formatIntakeResponses`); renders `TEXT` (with 500-char counter) and `DROPDOWN` questions dynamically from authoritative `intakeSchema`; handles empty schema by rendering null and leaving default flows unchanged; integrated into `/join/[eventId]` (`JoinQueueClient.tsx`) submitting `intakeResponses` to `tickets.joinQueue`; integrated into appointment booking under `/events/[eventId]` (`EventDetailsClient.tsx` -> `AppointmentSlotPicker.tsx`) submitting `intakeResponses` to `tickets.bookAppointment`; preserves slot selection and entered answers upon validation errors; 18 new automated tests in `tests/client/intake-attendee.test.tsx` covering empty schema, question rendering, client validation, character limits, dropdown options, stable ID keying, mutation payloads, and server snapshot verification (356/356 full test suite pass); typecheck, lint, build, and diff checks pass. See DEC-13.
  * *Evidence (Stage 5)*: Hardened schema loading in attendee flows (`JoinQueueClient`, `AppointmentSlotPicker`, `EventDetailsClient`) to distinguish valid empty schemas (`[]`), malformed schemas, and network/request failures—disabling submission and blocking question bypass on errors; added restrained "Intake Summary" card to attendee ticket view (`TicketView.tsx` & `TicketClient.tsx`) displaying question labels, saved answers, and question types from immutable snapshots without reconstructing from live schema; legacy tickets without snapshots omit the card without rendering blank space; integrated compact expandable intake detail view into host event dashboard (`HostDashboardClient.tsx`) across both `LIVE_QUEUE` (Currently Serving panel & Waiting list rows) and `APPOINTMENT` mode cards; verified authorization guards on server procedure `tickets.getTicket`, `tickets.listEventAppointments`, and `firestore.rules` (only ticket owner and event host can access responses; non-owners and public REST endpoints never receive attendee answers); added 10 Stage 5 automated tests and public REST privacy test (367/367 tests passing across 20 test suites); typecheck (`npx tsc --noEmit`), lint (`npm run lint`), and production build (`next build`) pass with zero errors. See DEC-13.
* [ ] **5.4** Event publishing, status transitions, and cancellation behavior.
  * *Status*: `[?]` (Pending DEC-05)
  * *Deliverable*: Event lifecycle mutations.
  * *Acceptance*: Events can be drafted, published, and closed based on approved policy.
* [x] **5.5** Cloud Storage uploads with access controls and validation.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-13
  * *Deliverable*: Image uploader and `storage.rules`.
  * *Acceptance*: Non-image files or files over 5MB are rejected by both client validation and Storage security rules.
  * *Evidence*: Created production-grade Firebase Storage security rules (`storage.rules`) version 2 matching `/events/{userId}/{fileName}` with public read (`allow read: if true;`), authenticated non-anonymous host upload/update strictly scoped to owner path (`request.auth.uid == userId`), max 5 MB size limit (`request.resource.size <= 5 * 1024 * 1024`), image content-type regex check (`request.resource.contentType.matches('image/(jpeg|jpg|png|webp|gif)')`), and isolated delete rule (`allow delete: if request.auth.uid == userId`) avoiding deletion null-resource crashes. Registered in `firebase.json`. Created standalone client/server safe validation utility in `src/lib/events/image-validation.ts` (`validateEventImageFile`, `getEventImageStoragePath`, `isHostStorageUrl`) enforcing size, MIME types, extensions, and host storage URL ownership checks. Created `src/lib/storage/event-images.ts` wrapping resumable uploads with progress callbacks and safe deletion. Built reusable `EventImageUploader` component with dark QueueFlow styling, drag-and-drop zone, local instant preview, progress percentage overlay with cancel support, change/remove controls ($\ge 44$px touch targets), and accessible error alerts. Integrated into both `/host/new` (`CreateEventClient.tsx`) and `/host/[eventId]/edit` (`EditEventClient.tsx`). Server procedures `events.create` and `events.update` in `src/server/trpc/routers/events.ts` validate `isHostStorageUrl` to reject cross-host file references with `FORBIDDEN`. In editing, initial persisted image is preserved and only deleted after successful mutation, while unpersisted session replacement images are safely deleted. Verified by 15 client unit tests in `tests/client/event-image-upload.test.tsx`, 6 server router tests in `tests/server/trpc/routers/events.test.ts`, and full 670 passing tests across 35 test suites.

## Phase 6 — Discovery and event details
* [x] **6.1** Search and category filtering.
  * *Status*: `[x]`
  * *Deliverable*: Discovery page query logic.
  * *Acceptance*: The list of events updates to match selected filters.
  * *Evidence*: Implemented on Home (`/`) and Discovery (`/events`) with text search (matching title, description, host, place), horizontal scrolling category pills (`CLINIC`, `RETAIL`, `OFFICE`, `EDUCATION`, `EVENT`, `OTHER`), and strict mode tab filtering (All Modes, Walk-in Queues, Appointments).
* [x] **6.2** List and map views (Google Maps integration).
  * *Status*: `[x]` Complete (Stages 1–4 complete).
  * *Reqs*: REQ-10
  * *Deliverable*: Embedded map component.
  * *Acceptance*: Active events appear as map markers accurately placed at their coordinates.
  * *Evidence (Stage 1)*: Extended `events.create` location schema with optional finite `lat` (-90 to 90) and `lng` (-180 to 180) coordinates; enforced atomic coordinate pair constraint (rejecting partial pairs); backward-compatible with legacy events without coordinates; persisted to Firestore document `location: { placeName, address?, lat?, lng? }`; public REST endpoints (`/api/v1/events` and `/api/v1/events/[eventId]`) expose coordinates; covered by 12 new automated tests across tRPC and REST test suites.
  * *Evidence (Stage 2)*: Built dependency-free `googleMapsLoader` and `LocationPickerMap` component adhering to QueueFlow Dark theme tokens (`#131127`, `#0B0A1A`, cyan/emerald). Hosts at `/host/new` can pin their exact venue via interactive map click/drag or manual coordinates drawer with strict validation (-90 to 90 lat, -180 to 180 lng). Visual confirmation badge ("Pinned (lat, lng)") with clear button. Strict geographic rules followed: no auto-geolocation, no invented/default coordinates, and clean omission of `lat`/`lng` when unpinned. Non-blocking fallback ensures event creation is never blocked if API key is absent or loading fails. Verified with 19 new tests across `create-event.test.tsx` and `location-picker.test.tsx` (402/402 test suite passing).
  * *Evidence (Stage 3)*: Implemented interactive List/Map discovery toggle on `/events` with single authoritative filtered collection (shared search, category, and mode tabs for ALL, LIVE_QUEUE, APPOINTMENT). Built `DiscoveryMap` using `googleMapsLoader` with QueueFlow dark palette and distinct SVG pins (cyan for Live Queue, indigo for Appointment). Only valid numeric coordinate pairs (`isCoordinateEvent`) generate markers; coordinate-less events remain accessible in List View with gentle map indicator. Marker selection triggers mobile bottom-sheet/floating drawer preview with accessible heading, dismiss button, venue details, and mode-aware CTA ("Join Queue" for LIVE_QUEUE, "Book Appointment" for APPOINTMENT). Resilient unconfigured/error fallback offers quick switch to List View. Verified with 13 new tests in `tests/client/discovery-map.test.tsx` (415/415 test suite passing).
  * *Evidence (Stage 4)*: Created reusable `EventVenueMap` component in `src/components/events/EventVenueMap.tsx` and integrated into `/events/[eventId]` (`EventDetailsClient.tsx`) across both `LIVE_QUEUE` and `APPOINTMENT` modes. Uses existing `loadGoogleMaps()` and `QUEUEFLOW_DARK_MAP_STYLES` to render an interactive venue map centered on authoritative coordinates with a custom pin. Implemented `buildGoogleMapsDirectionsUrl(lat, lng)` helper that strictly validates finite ranges (-90 to 90 lat, -180 to 180 lng) and builds an accessible directions URL (`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`) without embedding API keys or querying browser geolocation. Coordinate-less events render a clean text-only venue card without maps or broken links; missing/failed Google Maps loads gracefully display venue information with external directions fallback. Verified with 13 new tests in `tests/client/event-venue-map.test.tsx` (428/428 test suite passing).
* [x] **6.3** Event cards, cover images, distance when supported, queue status, and appointment availability.
  * *Status*: `[x]`
  * *Deliverable*: Event summary UI.
  * *Acceptance*: Cards render public details (live ticket counts pending phase 7).
  * *Evidence*: Implemented reusable mobile-first `EventCard` enforcing the strict single-mode product rule (an event is either WALK-IN or APPOINTMENT, never both). Walk-ins display "Join Queue" linking to `/join/${id}`; Appointments display "Book Appointment" linking to `/events/${id}`. Render category pill, active status indicator, host display name, place name, timezone metadata, and cover image with gradient scrim and brand fallback.
* [x] **6.4** Pagination.
  * *Status*: `[x]` Complete
  * *Reqs*: REQ-08
  * *Deliverable*: Cursor-based pagination.
  * *Acceptance*: Moving between pages produces no unintended duplicates or skipped records under the defined test conditions.
  * *Evidence*: Frontend cursor pagination implemented on `/events` using existing `GET /api/v1/events` endpoint with page size of 12 (`DEFAULT_PAGE_SIZE = 12`). Preserves `metadata.nextCursor` from API responses; renders mobile-first accessible **Load More Events** button (`data-testid="load-more-button"`) with loading spinner and disabled state (`isLoadingMore`) preventing duplicate concurrent requests; appends and deduplicates incoming items by `event.id` via `deduplicateEvents`; hides button when `nextCursor` is null; server-supported `categoryFilter` resets pagination to page 1 via pure `discoveryEventsReducer`, while client-side `searchQuery` and `modeFilter` operate purely in-memory across all accumulated pages without destroying loaded events or triggering redundant network fetches; abort controllers cancel active initial and load-more requests on category change and component unmount; request generation tracking (`requestIdRef`) prevents stale responses from overwriting newer states; load-more errors preserve existing events and cursor, allowing retry; truthful empty-state messaging distinguishes between empty matches in loaded results with more pages available versus exhausted searches; appended coordinate-bearing events flow directly into `DiscoveryMap` markers. Verified by 14 focused automated tests in `tests/client/discovery-pagination.test.tsx` (442/442 full test suite passing).
* [x] **6.5** Responsive, loading, empty, and error states.
  * *Status*: `[x]`
  * *Deliverable*: List view boundary handling.
  * *Acceptance*: No visual breakage on small screens or when zero events are found.
  * *Evidence*: Created `EventCardSkeleton` for lightweight skeleton loading states, empty discovery state with reset button, error boundary state with retry mechanism, fixed mobile `BottomNav` with safe-area padding (`pb-28`), and responsive grid scaling cleanly across mobile viewports (360px+, 390px+, 430px+) up to desktop. Unit tests verify mode constraints and routing. Next.js build succeeds with static and prerendered routes.

## Phase 7 — Live queue management
* [x] **7.1** Queue joining, sequential token generation, and live queue management sessions.
  * *Status*: `[x]` Complete
  * *Deliverable*: Atomic token assignment and host session lifecycle controls (`startSession`, `pauseSession`, `resumeSession`, `endSession`).
  * *Acceptance*: A ticket is issued with an incremented token sequence (e.g., `#A-12`); hosts can proactively start, pause, resume, and end queue sessions with server-authoritative ownership and atomic Firestore transactions; pausing blocks new joins and `callNext` while strictly preserving waiting order; resuming preserves FIFO order; ending a session permanently blocks further joins and calls; attendees receive real-time status notices for paused, ended, and scheduled queues.
  * *Evidence (Session v1, DEC-09)*: Lazy per-day Session creation inside the join transaction (`ensureSession`), operating-hours gating, distinct paused/ended/outside-hours errors. 77/77 Vitest tests in `tests/` pass.
  * *Evidence (Live Queue Sessions)*: Implemented transactional mutations in `src/server/trpc/routers/tickets.ts`: `startSession` (materializes today's session with `status: "ACTIVE"` for recurring or non-recurring events within operating hours, or activates `SCHEDULED`), `pauseSession` (transitions `ACTIVE` -> `PAUSED` without modifying queue state), `resumeSession` (transitions `PAUSED` -> `ACTIVE` preserving FIFO ordering), and `endSession` (transitions `ACTIVE`/`PAUSED` -> `ENDED` permanently closing the session). All mutations enforce event ownership (`hostProcedure`) and single-mode isolation (rejecting `APPOINTMENT` events). Added mobile-first host control bar to `HostDashboardClient.tsx` (Start, Pause, Resume, End Session with irreversible confirmation modal and remaining-attendee warning). Updated `TicketView.tsx` with distinct real-time alert banners for `PAUSED`, `ENDED`, and `SCHEDULED` queue sessions. Extended `FakeFirestore` with `.orderBy()` support. Verified by 26 server lifecycle tests (`tests/server/trpc/routers/tickets.session-lifecycle.test.ts`), 6 host dashboard tests (`tests/client/host-dashboard-session.test.tsx`), and 5 ticket view tests (`tests/client/ticket-session-status.test.tsx`) (713/713 full test suite pass, clean `tsc --noEmit`, clean ESLint, clean Next.js production build).
* [x] **7.2** Concurrency-safe ticket allocation.
  * *Status*: `[x]`
  * *Deliverable*: Transactional logic test.
  * *Acceptance*: Concurrent join requests cannot create duplicate sequence numbers or tokens.
* [x] **7.3** Live waiting counts and ticket status.
  * *Status*: `[x]`
  * *Deliverable*: Firestore aggregation.
  * *Acceptance*: The number of people waiting ahead is accurately derived without $O(N)$ document updates per call.
* [x] **7.4** Host dashboard and Call Next action.
  * *Status*: `[x]`
  * *Deliverable*: Host control interface.
  * *Acceptance*: Host clicking "Call Next" advances the correct oldest waiting ticket.
  * *Evidence (Session v1)*: Real E2E: host "Call Next Ticket" called `A1` (oldest), Session `currentlyServingSequence` 0 → 1, `activeWaitingCount` 2 → 1; guest A's ticket page showed CALLED in realtime; `A2` stayed WAITING; the dashboard called-ticket listener ran with no `failed-precondition` (BLK-03 index deployed).
* [x] **7.5** Skip, cancel, complete, and other transitions.
  * *Status*: `[x]`
  * *Deliverable*: Queue mutation endpoints.
  * *Acceptance*: Tickets correctly transition states based on resolved policies.
  * *Evidence (Task 7.5 v1, owner-approved decisions)*:
    - Implemented transactional mutations in `src/server/trpc/routers/tickets.ts`: `cancelTicket` (attendee own WAITING or host any WAITING; decrements Session `activeWaitingCount`), `completeTicket` (host only, CALLED -> COMPLETED, resets Session `currentlyServingSequence = 0`), `skipTicket` (host only, CALLED -> SKIPPED, resets `currentlyServingSequence = 0`), `markNoShowTicket` (host only, CALLED -> NO_SHOW, resets `currentlyServingSequence = 0`). All mutations enforce all reads before writes for Firestore transactional safety, check expected source states, and handle repeat requests idempotently.
    - Attendee UI (`src/app/ticket/[eventId]/[ticketId]/TicketClient.tsx`): Cancel button strictly visible while WAITING; confirmation dialog before cancellation; distinct realtime presentation and banners for COMPLETED, CANCELLED, SKIPPED, and NO_SHOW.
    - Host UI (`src/app/host/[eventId]/HostDashboardClient.tsx`): Complete, Skip, and No-Show action buttons in Currently Serving card; station renders vacant when `currentlyServingSequence === 0`; inline cancel button on waiting list rows with confirmation.
    - Tests: 16 new automated tests in `tests/server/trpc/routers/tickets.lifecycle.test.ts` (93/93 suite pass).
    - Real Firebase E2E (`queueflow-6e2cb`): Full automated Puppeteer lifecycle run verified: host completed A1, called next A2, skipped A2, called next A3, marked A3 as NO_SHOW, host cancelled waiting A4 from waiting list, attendee cancelled waiting A5 via modal confirmation. All 5 tickets preserved in Firestore with `resolvedAt`, `currentlyServingSequence === 0`, `activeWaitingCount === 0`.
* [ ] **7.6** Guest ticket status and recovery.
  * **7.6A** Same-session / same-browser guest ticket continuity: `[x]`
    * *Deliverable*: Authoritative active ticket detection and same-browser navigation continuity.
    * *Acceptance*: Attendees with active tickets (`WAITING`, `NEXT`, `CALLED`) for the current session are authoritatively detected via `tickets.getMyActiveTicket`; join flow presents "View My Ticket" instead of duplicate join; event details CTA dynamically links to active ticket; local storage strictly serves as an untrusted client UX hint; terminal tickets (`COMPLETED`, `CANCELLED`, `SKIPPED`, `NO_SHOW`) clear active navigation pointer and permit rejoining; duplicate joins remain transactionally rejected; unauthorized access returns no ticket info.
    * *Evidence*: 16 focused tests in `tests/server/trpc/routers/tickets.continuity.test.ts` and 7 tests in `tests/client/tickets-storage.test.ts` (116/116 full test suite pass). Typecheck (`tsc --noEmit`), lint (`eslint`), and Next.js build pass cleanly.
  * **7.6B** Cross-device / cleared-session ticket recovery: `[?]` (Pending cross-device recovery design & instructor confirmation)
* [x] **7.7** Live Queue Attendee Experience & Ticket Detail Realtime View.
  * *Status*: `[x]`
  * *Deliverable*: Mobile-first attendee Live Queue & Ticket Detail screen (`/ticket/[eventId]/[ticketId]`).
  * *Acceptance*: Realtime listeners for ticket, session, and event metadata; high-contrast readable ticket token (#A-12); status-specific experiences for all active (`WAITING`, `NEXT`, `CALLED`) and terminal (`COMPLETED`, `SKIPPED`, `NO_SHOW`, `CANCELLED`) states; derived people-ahead count without static persistence; currently serving display with vacant standby state; grounded estimated wait time fallback; attendee cancellation with confirmation strictly during WAITING; audio and haptic chime on transition to CALLED; active-ticket navigation pointer preservation and terminal cleanup; polished mobile loading skeleton and error states; full test coverage across all 16 specified requirements.
  * *Evidence*: 18 automated tests in `tests/client/ticket-detail.test.tsx` (143/143 full test suite pass). Realtime listener integration in `TicketClient.tsx` and modular presentation in `TicketView.tsx`. Typecheck (`tsc --noEmit`), lint (`npm run lint`), build (`npm run build`), and git diff check pass cleanly.
* [x] **7.8** Host Hub Navigation & Unified My Activity.
  * *Status*: `[x]`
  * *Deliverable*: Host Hub (`/host`), Unified My Activity (`/activity`), Profile (`/profile`), and target BottomNav IA.
  * *Acceptance*: Host Hub lists authorized events owned by caller with Manage CTAs; My Activity unifies Active Tickets, Upcoming Appointments, and History without mutually exclusive host/attendee roles; server-side queries (`events.listHosted` and `tickets.getMyTickets`) enforce strict authorization isolation; BottomNav implements the 4 target tabs (`Discover`, `My Activity`, `Host Hub`, `Profile`) with correct nested route active states.
  * *Evidence*: 19 automated tests in `tests/client/host-hub-activity.test.tsx` (162/162 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly.

## Phase 8 — Appointments
* [x] **8.1** Datepicker and available-slot selection.
  * *Status*: `[x]`
  * *Reqs*: REQ-14
  * *Deliverable*: Mobile-first accessible datepicker and available slot selection UI (`AppointmentSlotPicker`), timezone-aware operating schedule resolver (`schedule.ts`), and attendee integration on `/events/[eventId]`.
  * *Acceptance*: Attendees can browse dates and select explicitly configured time slots; timezone invariance is strictly maintained based on event timezone; past dates/times are disabled against event local time; one-time event date boundaries, schedule operating hours/rules, exceptions, and advance booking days are strictly enforced; slots are not fabricated when configuration is absent; slot duration and intervals respect event settings; selected slot is kept in client state ready for Phase 8.2 booking intake without claiming confirmed reservation.
  * *Evidence*: 20 automated tests in `tests/client/appointment-slots.test.tsx` (182/182 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly.
* [x] **8.2** Booking creation and conflict prevention.
  * *Status*: `[x]`
  * *Deliverable*: Authoritative server-side transactional appointment booking (`tickets.bookAppointment`), atomic capacity enforcement at `events/{eventId}/sessions/{dateId}/slots/{slotId}`, duplicate submission/idempotency protection, event-mode invariant reconciliation, attendee intake UI, and confirmed reservation card integration on `/events/[eventId]`, `/ticket/[eventId]/[ticketId]`, and `/activity`.
  * *Acceptance*: Strict event-mode invariant enforced (events are exclusively `LIVE_QUEUE` or `APPOINTMENT`); server independently validates publication status, schedule, exceptions, horizon, and slot configuration; atomic Firestore transaction enforces capacityPerSlot without overbooking under concurrent requests; duplicate submissions return existing reservation without double-counting; missing/invalid capacity fails closed; attendee intake collects minimal verified identity; confirmed reservation card displays authoritative booking details with navigation to ticket and activity views.
  * *Evidence*: 18 automated server-side integration & concurrency tests in `tests/server/trpc/routers/tickets.appointment.test.ts` plus updated UI tests in `tests/client/appointment-slots.test.tsx` (200/200 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly.
* [x] **8.3** Slot availability and time-zone handling.
  * *Status*: `[x]`
  * *Deliverable*: Canonical event IANA timezone scheduling model (`schedule.ts`), timezone-aware attendee dual-display (`AppointmentSlotPicker`, `TicketView`, `ActivityClient`), pure iterative UTC-convergence timezone math, date-boundary & midnight transition protections, daylight-saving rule compliance without hardcoded offsets, and past-slot event-local calculation.
  * *Acceptance*: Event's configured IANA timezone remains authoritative for all operating rules, date calculations, slot windows, and stored values; attendee browser timezone is distinguished as optional secondary display only when differing from event timezone; appointments crossing date boundaries display appropriate previous/next day notices while maintaining venue date authority; past slots are evaluated in event local time; one-time event date constraints remain strictly enforced; Phase 8.2 transactional capacity conflict guarantees are fully preserved.
  * *Evidence*: 17 automated tests in `tests/client/appointment-timezone.test.tsx` covering all 7 test categories (A-G) (219/219 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly with zero errors.
* [x] **8.4** Booking status and host visibility.
  * *Status*: `[x]`
  * *Deliverable*: Dedicated mobile-first Appointment Management view on the host dashboard (`HostDashboardClient.tsx`), host-authorized appointment status mutations (`tickets.checkInAppointment`, `tickets.completeAppointment`, `tickets.markAppointmentNoShow`, and `tickets.listEventAppointments`), attendee appointment status display (`TicketView.tsx`), composite Firestore index for appointment queries (`firestore.indexes.json`), and comprehensive unit & integration tests (`tests/server/trpc/routers/tickets.host-appointment.test.ts` and `tests/client/appointment-ticket-detail.test.tsx`).
  * *Acceptance*: Hosts see a chronological list of scheduled attendees grouped by event-local date with live status filters and attendee contact details; state machine enforces `BOOKED` -> `CHECKED_IN` -> `COMPLETED` and `BOOKED` -> `NO_SHOW` with atomic transactions, idempotency, and state guards; invalid transitions (e.g., direct completion from BOOKED, NO_SHOW from CHECKED_IN) are strictly rejected; host authorization is verified server-side (`ctx.user.uid === event.hostUserId`); event-mode isolation ensures LIVE_QUEUE and APPOINTMENT procedures never cross; walk-in queue concepts (position, wait count, token sequence, Call Next) are strictly omitted from appointment views; server timestamps (`checkedInAt`, `completedAt`, `noShowAt`, `resolvedAt`) are recorded without altering `createdAt`.
  * *Evidence*: 21 automated integration & authorization tests in `tests/server/trpc/routers/tickets.host-appointment.test.ts` and 4 client tests in `tests/client/appointment-ticket-detail.test.tsx` (244/244 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly with zero errors.
* [x] **8.5** Cancellation, rescheduling, early check-in.
  * *Status*: `[x]`
  * *Deliverable*: Server-authoritative transactional appointment cancellation (`tickets.cancelAppointment`) and rescheduling (`tickets.rescheduleAppointment`), slot capacity release and reservation enforcement, state guards preventing mutation of terminal states (`COMPLETED`, `NO_SHOW`, `CANCELLED`, `RESCHEDULED`) or checked-in bookings, duplicate booking protection, attendee & host authorization boundaries (`allowCancellation`, `allowRescheduling`, host ownership), attendee UI updates (`TicketView.tsx`, `TicketClient.tsx`, `ActivityClient.tsx`) with clear active/cancelled/rescheduled states and new booking links, host UI updates (`HostDashboardClient.tsx`) with cancel actions and filter tabs, and full automated integration test suite (`tests/server/trpc/routers/tickets.appointment-cancel-reschedule.test.ts`). Early check-in adheres to Phase 8.4 check-in model (manual host-controlled check-in without auto-timers).
  * *Acceptance*: Explicit attendee and host cancellation releases slot capacity immediately; cancellation idempotently handles repeat calls and records `cancelledAt`, `resolvedAt`, `cancelledBy`, and `cancellationReason`; rescheduling atomically releases the old slot and reserves the new slot, transitions the old ticket to `RESCHEDULED` with `rescheduledToTicketId`, and creates the new ticket as `BOOKED` with `rescheduledFromTicketId`; full slot capacity and duplicate bookings are prevented transactionally; event timezone semantics and mode isolation against walk-in queues are strictly preserved; attendee and host interfaces present real-time appointment states without queue concepts.
  * *Evidence*: 22 automated integration tests in `tests/server/trpc/routers/tickets.appointment-cancel-reschedule.test.ts` and 5 client tests in `tests/client/appointment-ticket-detail.test.tsx` (267/267 full test suite pass). `tsc --noEmit`, `npm run lint`, `npm run build`, and `git diff --check` all pass cleanly with zero errors.

## Phase 9 — Realtime social and feedback features
* [x] **9.1** Realtime comments without page refresh.
  * *Status*: `[x]`
  * *Reqs*: REQ-02
  * *Deliverable*: Dedicated comments tRPC router (`comments.list`, `comments.post`), server-side non-anonymous registered user gate (`requireRegisteredUser`), Firestore security rules (`firestore.rules` public read, server-mediated create, non-anonymous author/host update & delete), mobile-first real-time client feed (`EventComments.tsx`) with Firestore `onSnapshot` listener and tRPC fallback, character counter (500 chars max), verified host badge (`HOST`), and event detail integration (`EventDetailsClient.tsx`).
  * *Acceptance*: All visitors (including anonymous walk-in guests) can read event discussions in real-time without refreshing; only registered users with verified non-anonymous accounts can submit comments; submissions strictly validate non-empty text and <=500 characters; author identity and host status are derived authoritatively on the server; anonymous visitors receive an explanatory banner with a login/register CTA.
  * *Evidence*: 15 automated backend unit/integration tests in `tests/server/trpc/routers/comments.test.ts` and 9 client UI tests in `tests/client/event-comments.test.tsx` (737/737 full test suite pass). Multi-client headless browser E2E test verified: real DOM mounting, anonymous prompt, sign-in CTA redirect, empty state, real-time comment delivery via Firestore `onSnapshot` without page reload, second observer client reception, unauthenticated backend rejection (HTTP 401), and real-time deletion reflection. Live security rules verified via source inspection (no dedicated emulator runner present). Typecheck (`tsc --noEmit`), lint (`npm run lint`), build (`npm run build`), and `git diff --check` all pass cleanly with zero errors.
* [x] **9.2** Like/dislike functionality with live counts.
  * *Status*: `[x]`
  * *Reqs*: REQ-03
  * *Deliverable*: Dedicated announcements tRPC router (`announcements.list`, `announcements.post`, `announcements.react`), atomic transactional like/dislike/switch/toggle transitions (`adminFirestore.runTransaction()`), real-time announcement feed (`EventAnnouncements.tsx`) with `onSnapshot` listener and live counter badges, selected state highlighting (cyan for Like, rose for Dislike), anonymous visitor prompt (DEC-03), host broadcast composer (`HostAnnouncementComposer.tsx`), and event detail integration (`EventDetailsClient.tsx`).
  * *Acceptance*: A user can like or dislike event announcements with at most one active reaction per announcement; toggling the same reaction removes it; switching opposing reactions adjusts both counters atomically; counts cannot drop below zero; counts update in real time without refreshing for observing clients; anonymous visitors can view announcements and live counts but must authenticate to react; hosts can publish broadcasts from the dashboard.
  * *Evidence*: 18 automated backend unit/integration tests in `tests/server/trpc/routers/announcements.test.ts` (including true concurrent race condition tests using `Promise.all` across multiple simultaneous users) and 9 client UI tests in `tests/client/event-announcements.test.tsx` (764/764 full test suite pass). Complete multi-client headless browser E2E test verified: Host broadcast composition via `HostAnnouncementComposer` on host dashboard with character limit counter, real-time Firestore `onSnapshot` delivery to attendee feed without reload, registered attendee reaction lifecycle (Like -> Dislike switch -> Toggle off removal -> Re-like -> Persistence across browser reload), second observer client real-time count synchronization without refresh, authoritative Firestore reaction doc keyed by user UID, and non-host/unauthenticated rejection. Firestore security rules audited (`firestore.rules` public read, direct client writes blocked). Typecheck (`tsc --noEmit`), lint (`npm run lint`), build (`npm run build`), and `git diff --check` all pass cleanly with zero errors.
* [x] **9.3** Interactive ratings and aggregation.
  * *Status*: `[x]`
  * *Reqs*: REQ-07
  * *Deliverable*: Dedicated ratings tRPC router (`ratings.getSummary`, `ratings.submit`, `ratings.listReviews`), atomic transactional aggregate recalculation (`adminFirestore.runTransaction()`) maintaining `average`, `count`, and `totalScore` on `events/{eventId}`, server-side completed-ticket eligibility verification for both anonymous and registered visitors, interactive star rating UI (`EventRatingSection.tsx`) with accessible radiogroup buttons (1–5 stars), 500-character feedback comment with live counter, submitted rating display with inline edit mode, informative ineligible state notice with sign-in CTA, real-time Firestore `onSnapshot` metric listener, public attendee review feed without PII leakage, and ratings badges integrated on `EventCard` and `EventDetailsClient`.
  * *Acceptance*: Any attendee with at least one COMPLETED ticket or appointment for an event may submit a 1–5 star rating with optional feedback (max 500 chars); anonymous Firebase visitors as well as registered users are eligible upon ticket completion; users without a completed ticket cannot submit a rating; users may update their existing rating without incrementing total count; aggregate average and count update transactionally and accurately; aggregate ratings and public reviews are viewable by anyone without authentication; private attendee ticket IDs, user UIDs, and contact details are never leaked; discovery cards and event details prominently display star rating and count.
  * *Evidence*: 17 automated backend unit/integration tests in `tests/server/trpc/routers/ratings.test.ts` (including true concurrent race condition tests with 10 parallel submissions via `Promise.all`), 8 client UI tests in `tests/client/event-ratings.test.tsx`, and 44/44 test files passing across the full 789-test Vitest suite. Complete multi-client headless browser E2E test verified in Chrome: blocked ineligible attendee before ticket completion, interactive 5-star rating form rendered immediately upon ticket completion, successful rating submission with feedback comment, submitted rating card display with score, comment, and "Edit Rating" button, immediate aggregate recalculation to 5.0 (1 rating), independent second observer client viewing aggregate metrics and review comment without PII, attendee rating update from 5 to 4 stars with updated comment, aggregate score adjustment to 4.0 without counter drift (count remains 1), and clean Firestore database state and teardown. TypeScript (`tsc --noEmit`), ESLint (`npm run lint`), build (`npm run build`), and `git diff --check` all pass cleanly with zero errors.
* [ ] **9.4** Eligibility, abuse prevention, pagination, and security.
  * *Status*: `[?]` (Pending DEC-03)
  * *Deliverable*: Social rules.
  * *Acceptance*: Implemented based on guest eligibility policies.

## Phase 10 — Notifications and host communication
* [x] **10.1** Ticket status alerts and queue announcements.
  * *Status*: `[x]`
  * *Deliverable*: Real-time ticket state transition listener (`TicketClient.tsx`, `TicketStatusAlert.tsx`, and `src/lib/tickets/alerts.ts`).
  * *Acceptance*: Client detects genuine queue position changes without reload; suppresses alert on initial snapshot; delivers distinct audio chime and haptic feedback for NEXT_IN_LINE (NEXT) and CALLED transitions; flashes browser tab title with token until dismissed or resolved; provides user sound toggle with AudioContext unlocking; prevents duplicate alerts across snapshots and reconnects; dismisses alert cleanly without losing ticket status.
  * *Evidence*: 28 automated client tests in `tests/client/ticket-alerts.test.tsx` (covering Web Audio synthesis, haptic vibration fallbacks, document title flashing and restoration, alert deduplication, session storage persistence, UI components, and the transition state machine), 45/45 test files passing with 825/825 tests in the full Vitest regression suite. End-to-end multi-state browser test verified in headless Chrome: initial WAITING ticket loads without alerts; real-time host update to NEXT triggers in-tab NEXT banner and `🔔 UP NEXT (A1)!` title flashing; sound toggle switches between Sound On and Muted; real-time host update to CALLED renders high-priority `IT'S YOUR TURN!` banner and `🚨 YOUR TURN (A1)!` title flashing; attendee dismissal immediately stops title flashing, restores base title, and collapses banner while preserving ticket status on hero card; transition to COMPLETED resolves smoothly with full teardown. TypeScript (`tsc --noEmit`), ESLint (`npm run lint`), build (`npm run build`), and `git diff --check` all pass with zero errors.
* [x] **10.2** In-tab visual, audio, and other supported notifications.
  * *Status*: `[x]`
  * *Deliverable*: Progressive in-app queue proximity alerts (`resolveProximityTier`), three distinct multi-frequency Web Audio chimes (Level 1 D5 587Hz sinusoidal decay, Level 2 D5->A5 ascending tones, Level 3 triple urgent chime), three distinct vibration patterns (`[100]ms`, `[150, 100, 150]ms`, `[300, 150, 300, 150, 450]ms`), independent sound and vibration preferences, interactive alert previews with truthful device detection, notification category preferences, and full attendee settings modal (`NotificationPreferences.tsx`) accessible directly from the ticket view.
  * *Acceptance*: Proximity alerts trigger progressively: Level 1 ("You're getting closer!") at 2 people ahead, Level 2 ("You're up next!") at 1 person ahead, 0 people ahead while WAITING correctly preserves Level 2 without falsely claiming CALLED, and Level 3 ("It's your turn!") triggers only upon authoritative CALLED status; direct jumps across multiple thresholds deliver the appropriate highest proximity tier without skips; sound and vibration settings function independently in localStorage without page reload; interactive previews force audio/vibration without permission prompts; vibration absence on iOS Safari/desktop is truthfully indicated; session-scoped deduplication suppresses re-triggers on initial snapshots, reconnects, or remounts; attendee alert dismissal cleanly hides banner and restores base tab title.
  * *Evidence*: 27 automated client tests added in `tests/client/ticket-alerts.test.tsx` (55 total alert tests, covering proximity tier resolution, audio synthesis, vibration fallbacks, independent preference management, category settings, session deduplication, `TicketStatusAlert` UI for CLOSER, `NotificationPreferences` modal rendering and previews, and progressive transition state machine with direct jumps), 45/45 test files passing with 852/852 tests in the full Vitest regression suite. End-to-end mobile browser test verified in headless Chrome (`scratch/e2e-ticket-proximity.mjs`): attendee loaded WAITING ticket with 3 people ahead without alerts; host advancing queue to 2 people ahead triggered Level 1 banner ("You're Getting Closer!") and `🔔 2 AHEAD (A4)!` title flashing; opening Preferences modal, toggling settings, and triggering Level 1/2/3 interactive sound previews displayed feedback toast; host advancing queue to 1 person ahead triggered Level 2 banner ("You're Next in Line") and `🔔 UP NEXT (A4)!` title flashing; advancing to 0 people ahead while WAITING correctly maintained Level 2 without premature CALLED alert; host calling ticket triggered Level 3 banner ("IT'S YOUR TURN!") and `🚨 YOUR TURN (A4)!` title flashing; attendee dismissal immediately removed banner and restored base document title. TypeScript (`tsc --noEmit`), ESLint (`npm run lint`), build (`npm run build`), and clean Firestore teardown all passed with zero errors.
* [x] **10.3** FCM Infrastructure & Browser Push Notifications.
  * *Status*: `[x]`
  * *Reqs*: REQ-19, REQ-20
  * *Deliverable*: Production-grade Web Push notifications using Firebase Cloud Messaging (`firebase/messaging` client SDK and `firebase-admin/messaging` server SDK). Includes root-scoped service worker (`public/firebase-messaging-sw.js`), client-side messaging module (`src/lib/notifications/messaging.ts`), server device installation registry (`src/server/trpc/routers/notifications.ts`), server push dispatcher (`src/server/notifications/dispatcher.ts`), post-transaction queue proximity and host announcement triggers (`tickets.ts`, `announcements.ts`), Firestore security rules locking `/device_installations` to server-only access, category preference synchronization, and full attendee settings UI (`NotificationPreferences.tsx`) with browser push controls and graceful degradation.
  * *Acceptance*: Browser attendees (both anonymous and registered) can explicitly enable background Web Push notifications; device installation tokens are stored in a top-level collection keyed by deterministic SHA-256 token hashes with authoritative UID derivation from `ctx.user.uid`; account switching safely reassigns device ownership without duplicates; push dispatcher sends FCM messages via `sendEachForMulticast` strictly post-transaction; dead or unregistered tokens (`messaging/registration-token-not-registered`, `messaging/invalid-registration-token`) are automatically pruned from Firestore; queue proximity pushes preserve progressive semantics (Level 1 at 2 people ahead, Level 2 at 1 person ahead, 0 people ahead while WAITING sends no push, Level 3 strictly upon CALLED) with durable `highestPushedTier` tracking; announcements dispatch to active ticket holders (WAITING, NEXT, CALLED, CHECKED_IN) with 120-char truncation; permission denials or unsupported platforms gracefully fall back to active in-tab audio chimes, device vibration, visual banners, and tab title flashing.
  * *Evidence*: 31 automated unit and integration tests across 4 test suites: `tests/server/notifications/dispatcher.test.ts` (9 tests), `tests/server/notifications/queue-mutation-dispatch.test.ts` (6 tests), `tests/server/trpc/routers/notifications.test.ts` (9 tests), and `tests/client/browser-push.test.tsx` (7 tests). All 49 test files with 883/883 tests passing in the full Vitest regression suite. Comprehensive queue mutation dispatch audited and verified across `callNext`, `cancelTicket`, `completeTicket`, `skipTicket`, and `markNoShowTicket`. E2E browser verification (`scratch/verify-sw-and-ui.mjs`) verified: root-scoped service worker availability with valid compat libraries, headless Chrome service worker registration with scope `http://localhost:3000/`, and browser Push/Notification API capability detection. TypeScript (`tsc --noEmit`), ESLint (`npm run lint`), and Next.js production build (`npm run build`) all pass with zero errors.
* [ ] **10.4** Capacitor/FCM integration where required and supported (Dedicated Android Application — Option B).
  * *Status*: `[~]` In Progress (Tasks 10.4.1–10.4.5 complete; Task 10.4.6 in progress)
  * *Reqs*: REQ-19, REQ-20
  * *Deliverable*: Dedicated bundled React/Vite/Capacitor Android application (`com.queueflow.app`), shared Firebase project, Next.js backend connectivity, native Android push client, and attendee queue experience.
  * *Subtasks*:
    * [x] **10.4.1** Dedicated mobile foundation: Isolated `mobile/` workspace with React 19, Vite, TypeScript, Tailwind CSS v4, and Capacitor 8; `com.queueflow.app` permanent ID; HTTPS WebView scheme; clean build & sync pipelines (Committed: `b972fc5`).
    * [x] **10.4.2** Mobile backend connectivity and authentication: Anonymous session auto-provisioning, reload session restoration, identity-preserving account linking, bearer ID-token injection via mobile tRPC and REST, strict server CORS on `/api/trpc` and `/api/v1/events` (Committed: `2fd71b0`).
    * [x] **10.4.3** Backend compatibility verification and necessary adjustments: CORS production hardening (dev origin gating by `NODE_ENV`), REST route error response CORS header preservation, API configuration safety & production warnings, malformed response resilience, and full regression test suite (Committed: `b41795f`).
    * [x] **10.4.4** Native Android configuration and FCM push integration: Android platform initialization, `@capacitor/push-notifications` setup, native FCM channel configuration (`queueflow_alerts`), foreground/background push listeners, token registration with Next.js backend (`platform: 'android'`), unregister on sign-out, permission prompt on explicit user action, and live emulator verification.
    * [x] **10.4.5** Attendee mobile experience: Real-time ticket tracking, wait position presentation, and attendee notification preferences on mobile.
      * *Status*: `[x]`
      * *Evidence*: Delivered Stage 4 live queue ticket tracking (`mobile/src/screens/TicketDetailScreen.tsx` and `tests/mobile/active-tickets.test.tsx`, committed `ac924e2`). Implemented Stage 5 appointments and unified history in `mobile/src/screens/MyActivityScreen.tsx` and `mobile/src/screens/AppointmentDetailScreen.tsx`. Implemented Stage 6.1 notification preferences hook and Stage 6.2 settings UI (committed `797f6fd`). Implemented Stage 6.3.1 Push Notification Coordinator and sole listener ownership (committed `d1bdb95`). Implemented Stage 6.3.3 local debug WebView connectivity (committed `6d11d44`). Delivered Stage 6.3.4 Brand Identity & Header Parity and Final Corrections: ported canonical `QueueFlowLogo` SVG and component (`mobile/src/components/brand/QueueFlowLogo.tsx`) with 3 squircle phase nodes, linear gradients (`qf-mob-node1/2/3`, `qf-mob-rim2/3`), ambient glow filter (`qf-mob-glow`), drop shadow filters (`qf-mob-shadow-1/2`), and all variants (`icon`, `full`, `stacked`, custom sizes); established brand tokens in `mobile/src/index.css` (midnight background `#0B0A1A`, text `#F8FAFC`, Plus Jakarta Sans font); replaced generic header in `mobile/src/App.tsx` by eliminating generic `Layers` icon, "Android Edition" subtitle, and debug session status pill, rendering canonical `QueueFlowLogo variant="full" size="md"` (40px SVG, `text-2xl` wordmark) wrapped in an accessible home-navigation button with sticky `bg-[#131127]/80` backdrop-blur surface, border `border-white/5`, and ambient cyan/indigo lighting blobs; fixed viewport sticky pinning during scroll by removing `overflow-x-hidden` from the root scrolling container while isolating clipping to the fixed ambient glow layer to guarantee 0 horizontal overflow; aligned `mobile/src/components/BottomNav.tsx` with canonical dark surface `bg-[#131127]/90 backdrop-blur-xl border-t border-white/10`, 48px touch targets, cyan active state (`text-cyan-400 font-semibold`), and glowing cyan dot indicator (`shadow-[0_0_6px_rgba(6,182,212,0.8)]`). Delivered Stage 6.3.5 Explore Screen Discovery Feed Parity: Implemented `fetchDiscoveryEvents()`, `deduplicateEvents()`, `isAppointmentEvent()`, and `isLiveQueueEvent()` in `mobile/src/lib/api.ts` querying canonical `GET /api/v1/events` with category, limit, and cursor support; defined authoritative `DiscoveryEventItem` type preserving backend `LIVE_QUEUE` and `APPOINTMENT` modes; built polished mobile `EventCard.tsx` (single-column layout, midnight glass surface, cyan LIVE_QUEUE badge, indigo APPOINTMENT badge, active status pulse, star rating display, timezone, location place name, image loading with `QueueFlowLogo` fallback, and disabled Coming Soon action button); built `EventCardSkeleton.tsx` matching card dimensions; implemented `ActiveTicketBanner.tsx` fast-resume banner connected to `useMyTickets()` and `openTicketDetail()`; replaced mock campus services and debug diagnostic card in `mobile/src/screens/ExploreScreen.tsx` with full discovery feed (hero intro, search bar across title/desc/host/place, 3-mode segmented controls, horizontal category carousel with all 6 canonical categories from `mobile/src/lib/categories.ts`, cursor pagination, empty/error/loading states, and race-condition cancellation). Delivered Stage 6.3.5 Final Corrections: Resolved client-side search pagination boundary where search matched 0 items on loaded pages but unconsumed cursor pages remained; updated `mobile/src/screens/ExploreScreen.tsx` to display `"No Matches in Loaded Events"` with explanation (`"No matching events found in the items loaded so far. Load more events or adjust your filters."`) and render `{renderLoadMoreSection()}` beneath empty filter message, seamlessly evaluating newly appended pages against preserved search query and active filters via `useMemo`; preserved `"No Matching Queues Found"` with clear-filters action when cursor is null; updated `deduplicateEvents()` in `mobile/src/lib/api.ts` to eliminate duplicate event IDs within incoming pages themselves as well as across pages; added comprehensive regression suite across 5 scenarios in `tests/mobile/explore-discovery.test.tsx` (32/32 passing tests). Delivered Stage 6.3.6 Profile & Authentication Polish & Corrective Pass: Replaced raw Firebase UID and developer jargon in `mobile/src/screens/ProfileScreen.tsx` with clean 'Guest Attendee' identity card and 'Registered Member' card adhering to the canonical QueueFlow midnight dark theme; introduced `mobile/src/components/auth/MobileAuthModal.tsx` supporting 'Save This Session' (guest credential linking preserving UID and all guest-owned tickets/appointments) and 'Sign In' (existing member authentication); implemented active records check requiring explicit attendee confirmation before switching sessions if active queue tickets or active appointments (`BOOKED`, `CHECKED_IN` via `filterActiveAppointments()`) exist on the device, truthfully warning that guest records do not transfer; blocked sign-in while ticket queries are loading (`records-checking-indicator`) or failed (`records-check-error` with retry action) so decisions only execute on resolved data; decoupled `linkWithCredential()` from `updateProfile()` so transient display name failures do not destroy linked credentials or re-prompt registration; preserved push token cleanup before sign-out and automatic guest re-provisioning after sign-out; updated Vitest configuration to unify Firebase subpath aliases across workspaces. Verified by 27/27 passing tests in `tests/mobile/profile-auth.test.tsx`, 275/275 passing mobile tests across 12 test files, 1,178/1,178 passing tests across full project suite (63 test files), clean root and mobile TypeScript checks (`tsc --noEmit`), clean ESLint (`npm run lint`), successful mobile dev & production builds, and Capacitor Android sync.
    * [~] **10.4.6** End-to-end verification: Full end-to-end validation across backend, Firebase, and native Android APK/emulator.
      * *Status*: `[~]` In Progress (Stage 3E Notification Lifecycle & Stage 3E.11–3E.12 Sound/Vibration Verification Complete; Live Ticket Deep-Link & Pre-Auth Action Buffering Pending).
      * *Deliverable*: Controlled live runtime verification and automated regression test coverage across Android push notification lifecycles (foreground, background, cold-start, sound, vibration, deep linking, and auth readiness).
      * *Acceptance*: FCM messages deliver across all application lifecycle states; native notifications appear in Android system shade with the versioned `queueflow_alerts_v2` channel using Android's system default notification sound and vibration; foreground notifications present interactive in-app banners; background and cold-start notifications resume/launch the app and route to the appropriate screen with authentication readiness and duplicate-tap protection.
      * *Evidence (Stage 3E & Stage 3E.11–3E.12)*: Verified controlled Android push notification pipeline, coordinator lifecycle, and v2 audio/vibration repair on `emulator-5554` (`com.queueflow.app`, Firebase project `queueflow-6e2cb`, UID `G0163dl1oFeMffU640cMEUgwn7R2`, installation `9d1d8d472547079e8b9b7ea902a572215416aa743a19899569a3ff28abbc1b56`):
        * **Automated Unit & Lifecycle Test Suite**: 43/43 tests passing in `tests/mobile/push-coordinator.test.tsx`, 22/22 in `tests/mobile/notifications.test.ts`, and 9/9 in `tests/server/notifications/dispatcher.test.ts` (part of 1,214/1,214 passing tests across 63 suites in Stage 3E.11), covering startup lifecycle, permission activation, React StrictMode double effect protection, queue & appointment routing, payload fallback to My Activity, foreground banner display and auto-dismissal, 1500ms rapid-tap debouncing, auth-not-ready buffering, UID change cleanup, retained cold-start action processing, sole listener ownership, `queueflow_alerts_v2` channel creation without custom sound URI, and dispatcher `channelId` targeting.
        * **Runtime Verified Scenarios (Stage 3E.6–3E.8B)**:
          1. *Foreground Notification & Banner Interaction*: Delivered direct FCM message (`0:1794491256549695%ffee1bc5ffee1bc5`); verified foreground in-app banner rendering (`data-testid="foreground-notification-banner"`), 6s auto-dismissal, manual banner action tap, and immediate transition from Profile to My Activity (`0:1794497350204520%ffee1bc5ffee1bc5`).
          2. *Background FCM Delivery & System Notification*: Delivered direct FCM message (`0:1794497980869156%ffee1bc5ffee1bc5`) while app was backgrounded via Android Home; verified system notification appearance in notification shade under `queueflow_alerts` channel (`importance=4`).
          3. *Background Notification Tap & Navigation*: Tapped shade notification (`[231,667][996,718]`); verified app resumed to foreground, Capacitor dispatched `pushNotificationActionPerformed`, coordinator routed to My Activity, and notification auto-canceled from shade.
          4. *Terminated-Process FCM Delivery*: Cleanly killed background app process via `am kill com.queueflow.app` (verified `pidof` empty and `stopped=false` with Google Play Services PID 14430 active); dispatched direct FCM announcement (`projects/queueflow-6e2cb/messages/0:1794498986937206%ffee1bc5ffee1bc5`); verified system notification arrived in notification shade while app process remained absent.
          5. *Genuine Cold-Start Launch & Process Creation*: Tapped notification in shade; verified Android cold-booted `com.queueflow.app` with fresh process PID `20931` (previous PID 17143 dead); verified Capacitor `PushNotificationsPlugin` initialized and delivered `pushNotificationActionPerformed` event.
          6. *Authentication Resolution & Cold-Start Navigation*: Verified Firebase Auth initialized, push coordinator consumed launch action, debounced against duplicate execution, navigated exactly-once to My Activity tab (verified via CDP and screenshot), and auto-canceled notification from shade.
        * **Runtime Sound & Vibration Verification (Stage 3E.12)**:
          7. *Asset Sync & In-Place Update*: Synced updated web bundle (`npx cap sync android`), built debug APK (`./gradlew assembleDebug`), and performed in-place update (`adb install -r`) preserving app data. Note: A prior emulator shutdown between Stage 3E.8B and Stage 3E.12 cleared earlier volatile Android notification shade history before Stage 3E.12 preflight.
          8. *Auth & Installation Continuity*: Launched updated app (PID `5337`), verified WebView `firebaseLocalStorageDb` auth UID remained `G0163dl1oFeMffU640cMEUgwn7R2`, and confirmed Firestore `device_installations/9d1d8d472547079e8b9b7ea902a572215416aa743a19899569a3ff28abbc1b56` remained unchanged (`hashMatches: true`, `updatedAt: 2026-11-12T13:38:37.473Z`).
          9. *Channel Configuration Verification*: `dumpsys notification --noredact` confirmed `queueflow_alerts_v2` registered with `mImportance=4` (HIGH), `mSound=content://settings/system/notification_sound` (Android system default notification sound), `mVibrationEnabled=true`, and legacy `queueflow_alerts` channel retained (`mDeleted=false`).
          10. *Controlled Direct FCM Sound & Vibration Playback*: Sent one direct `ANNOUNCEMENT` FCM message (`projects/queueflow-6e2cb/messages/0:1794586513972640%ffee1bc5ffee1bc5`) targeting `queueflow_alerts_v2` while backgrounded; verified shade delivery (`isNoisy=true`, `mSoundNotificationKey` & `mVibrateNotificationKey` matched). Runtime playback verified via AudioService `PlaybackActivityMonitor` (`MediaPlayer` `piid:143`, `USAGE_NOTIFICATION`, unmuted ~1.9s playback on speaker `deviceIds:[2]`), `media.audio_flinger` (`AT::add`/`AT::remove` on `STREAM_NOTIFICATION`, `Total writes` `136` → `346`, `Frames written` `147968` → `376448`), HAL signal-power waveform (`-18.1 dBFS` peak across ~1.7s), and `dumpsys vibrator_manager` (`955ms` `USAGE_NOTIFICATION` vibration pattern).
          11. *Post-Test Integrity*: Verified PID `5337` remained healthy with zero crashes/ANRs, shade preserved test + baseline notifications, Firestore state remained untouched, and Git HEAD (`f9eb9bf7e5d5b1ece46dd7caed65c31fdb071800`) and modified working-tree files remained preserved.
        * **Automated-Test Verified (Unit / Synthetic)**:
          * Buffering incoming notification action when auth is loading (`authLoading === true`) and dispatching upon resolution.
          * Discarding buffered action if user signs out or UID changes before auth resolution.
          * Consuming and routing retained cold-start action delivered before coordinator listener attached.
          * React StrictMode double effect resilience without duplicate listeners.
        * **Outstanding / Not Independently Verified at Runtime**:
          * Runtime verification of notification action buffering while authentication is unresolved, including exactly-once dispatch after authentication and pending-action cleanup on sign-out or UID change.
          * Runtime verification of ticket-specific notification deep linking using a valid active ticket belonging to the verified test UID.
* [x] **10.5** Permission-denied and unsupported-platform fallbacks.
  * *Status*: `[x]` (Core Android runtime & automated cross-runtime fallback verification complete; bounded runtime exclusions noted below)
  * *Deliverable*: Degradation check across web (`src/lib/notifications/messaging.ts`, `src/components/notifications/NotificationPreferences.tsx`) and mobile Android (`mobile/src/lib/notifications.ts`, `mobile/src/components/PushNotificationCard.tsx`, `mobile/src/components/NotificationPreferencesCard.tsx`, `mobile/src/components/PushNotificationCoordinator.tsx`).
  * *Acceptance*: Application functions normally without errors when push is blocked, unsupported, or missing the native push plugin; promptable and OS-blocked states are distinguished; clear Settings guidance and live queue-tracking fallback explanations are shown when OS intervention is required; Profile notification cards stay synchronized without restart.
  * *Evidence (Stages 3E.13B.6B & 3E.13B.6C + Task 10.3 Web Fallbacks)*:
    * **Web Fallbacks (Task 10.3)**: Verified in `tests/client/browser-push.test.tsx` (7/7 passing) — `getNotificationPermission()`, `isPushSupported()`, and `NotificationPreferences.tsx` gracefully degrade on `'denied'` / `'unsupported'` to in-tab audio chimes, vibration, and visual banners.
    * **Automated Mobile Fallbacks & Regression Suite (Stage 3E.13B.6B)**: Guarded all `PushNotifications` calls with `isPushPluginAvailable()` (`Capacitor.isPluginAvailable('PushNotifications')`), separated `'auth-required'` from `'unsupported'`, prevented uncaught rejections on plugin errors, hid `queueflow_alerts_v2` channel row outside native Android/available plugin, added `subscribeToPushState()` live sync between `PushNotificationCard` and `NotificationPreferencesCard`, and updated fallback UI states (`Not Requested`, `Granted`, `Denied`, `Android Only`, `Unavailable`, `Sign-In Required`, `Unavailable / Error`). Verified via `npx vitest run tests/mobile/` (12 files, 318/318 tests passing including unsupported-platform and missing-plugin unit/component tests), root `npx tsc --noEmit`, `cd mobile && npm run typecheck && npm run build:dev`, and `npm run lint` (0 errors, 1 pre-existing warning in `tests/e2e/smoke.mjs`).
    * **Android Emulator Runtime Verification (Stage 3E.13B.6C, `emulator-5554`, Android 17 / SDK 37, `com.queueflow.app`, PIDs `7475`/`7718`/`8380`)**:
      * *Granted → Promptable → OS-Blocked → Restored Lifecycle*: Confirmed initial `POST_NOTIFICATIONS` granted UI (`Granted`, `Inactive` registration until registered); after reversible `pm revoke`, `checkPermissions()` returned `'prompt'` (`Not Requested`, interactive `Enable Notifications`); after tapping `Don’t allow` on the OS prompt (`USER_FIXED`), `checkPermissions()` returned `'denied'`, `PushNotificationCard` displayed `Permission: Denied`, disabled repeat prompts (`Blocked in Android Settings`), showed `Android Settings -> Apps -> QueueFlow -> Notifications` instructions plus live My Activity continuity copy, and synchronized `NotificationPreferencesCard` (`Notifications blocked by system settings`) live without restart. Restored `POST_NOTIFICATIONS` via `pm grant` and `pm clear-permission-flags ... user-fixed`; verified restoration to `Permission: Granted`, `Registration State: Inactive` (not falsely Active), clean Logcat, and unchanged Firebase Auth UID (`G0163dl1oFeMffU640cMEUgwn7R2`).
      * *Core Navigation & Functional Health While Denied*: `Explore` (8 services + `Walk-in` filter), `My Activity` (`Active`, `Appts`, `History` tabs), and `Profile` (preference card + interactive category switches) operated without crashes, ANRs, or notification errors.
    * **Unverified Runtime Scenarios & Known Platform Caveat**:
      * *Not Verified in Native APK Runtime*: Native missing-plugin APK scenario (verified via automated tests only, as `PushNotifications` is compiled into the APK); live notification category preference-save write mutation and live `TicketDetailScreen` navigation while denied (not executed due to the strict no-Firebase-mutation constraint and zero pre-existing tickets for UID `G0163dl1oFeMffU640cMEUgwn7R2`).
      * *Known Capacitor Implementation Detail*: Capacitor 8's `Bridge` caches `'denied'` in `PluginPermStates.xml` and `PushNotificationsPlugin.requestPermissions()` returns early when already granted; while `checkPermissions()` accurately returns `'granted'` when permission is granted, that stale cached entry is not automatically cleared by Android Settings permission toggles (implementation detail in Capacitor Android, not a QueueFlow defect).

## Phase 11 — Generative AI
* [~] **11.1** AI assistant interface and backend route.
  * *Status*: `[~]` *(Implemented locally in `R3-A`; live Gemini/OpenAI provider & APK verification pending `Phase R5`)*
  * *Reqs*: REQ-23
  * *Deliverable*: Chat UI and secure route handler.
  * *Acceptance*: User can submit a message and receive an AI response.
* [~] **11.2** Server-side API key handling.
  * *Status*: `[~]` *(Implemented locally & secret-scanned clean; live Vercel/provider key validation pending `Phase R5`)*
  * *Deliverable*: Node.js environment usage.
  * *Acceptance*: API keys are not exposed in client-side bundles.
* [~] **11.3** Input validation, rate limiting, safe error handling, and usage controls.
  * *Status*: `[~]` *(Implemented locally in `R3-A`/`R4-B`/`R4-B.1`; live throttling & emulator rules verification pending `Phase R5`)*
  * *Deliverable*: Protection logic.
  * *Acceptance*: Excessive requests from a single client are rejected.
* [~] **11.4** QueueFlow-specific contextual assistance.
  * *Status*: `[~]` *(Implemented locally via `src/server/ai/context.ts`, `memory.ts`, and `prompt.ts`; live QA pending `Phase R5`)*
  * *Deliverable*: System prompt engineering.
  * *Acceptance*: AI relies on provided event/queue context to answer questions.
* [~] **11.5** Clear distinction between actual database-backed answers and general AI-generated advice.
  * *Status*: `[~]` *(Implemented locally in `ChatClient.tsx` & `AiChatScreen.tsx`; live QA pending `Phase R5`)*
  * *Deliverable*: Disclaimers/UI styling.
  * *Acceptance*: AI responses are clearly demarcated from authoritative host information.

## Phase 12 — On-device machine learning
* [~] **12.1** TensorFlow.js wait-time prediction model and pipeline.
  * *Status*: `[~]` *(Implemented locally in `R3-B` via `ml/features.ts` & `ml/predictor.ts`; live telemetry & WebView verification pending `Phase R5`)*
  * *Reqs*: REQ-12
  * *Deliverable*: Local TFJS prediction logic.
  * *Acceptance*: Inference is demonstrated locally on the user's device without a remote ML server API call.
* [~] **12.2** Baseline fallback implementation.
  * *Status*: `[~]` *(Tier 1 baseline & Tier 2 Winsorized EWMA verified locally; live telemetry pending `Phase R5`)*
  * *Deliverable*: Cold-start math fallback.
  * *Acceptance*: The baseline fallback works correctly when training examples are insufficient.
* [~] **12.3** Model loading, validation, and failure fallback.
  * *Status*: `[~]` *(Holdout gating & fail-safe fallback unit-tested locally; live APK WebView check pending `Phase R5`)*
  * *Deliverable*: Lazy load handling.
  * *Acceptance*: A failure to load the TFJS bundle gracefully reverts to the baseline without breaking the UI.

## Phase 13 — REST APIs and tRPC
* [~] **13.1** Define and verify the tRPC router and protected procedures.
  * *Status*: `[~]` *(R4-B removed `protectedCheck`/`hostCheck` test procedures from production `appRouter`, refactored `src/server/trpc/trpc.test.ts` to test middleware via a local test router, trimmed `tickets.joinQueue` `name`/`phone`, and added best-effort per-instance sliding-window rate limits to `tickets.joinQueue` [`15/60s` UID, `120/60s` IP], `users.checkUsernameAvailability` [`45/60s` UID, `150/60s` IP], and REST `/api/v1/events` [`180/60s` IP] + `/api/v1/events/[eventId]` [`240/60s` IP]; live deployment & distributed rate limiting remain open in `Phase R5`)*
  * *Reqs*: REQ-18
  * *Deliverable*: Server-side tRPC endpoints.
  * *Acceptance*: Typed mutations execute via Next.js server components using the Firebase Admin SDK.
* [x] **13.2** Implement required REST Route Handlers.
  * *Status*: `[x]`
  * *Reqs*: REQ-19
  * *Deliverable*: `app/api/` handlers.
  * *Acceptance*: Designated REST endpoints (e.g. `/api/v1/events`) return valid JSON responses.
* [x] **13.3** Validate inputs, status codes, authentication, authorization, and error responses.
  * *Status*: `[x]`
  * *Deliverable*: API error boundaries.
  * *Acceptance*: Invalid inputs yield 400 Bad Request; unauthorized calls yield 401/403.

## Phase 14 — External media and file storage
* [~] **14.1** YouTube or other approved external audio/video embedding.
  * *Status*: `[~]` *(Web verified in Stage 3F.1; Mobile `youtube.ts` / `EventDetailScreen.tsx` unit-tested locally, live APK playback pending `Phase R5`)*
  * *Reqs*: REQ-09
  * *Deliverable*: Iframe integration.
  * *Acceptance*: Hosted YouTube videos can be played within the event details page.
* [~] **14.2** Verify the actual required media playback and storage behavior.
  * *Status*: `[~]` *(Web Storage & `R1.1.2` Mobile cleanup mocked/verified locally; live APK Storage & YouTube playback verification pending `Phase R5`)*
  * *Deliverable*: Manual verification evidence.
  * *Acceptance*: Media plays across common browsers; images upload successfully to Firebase Storage.

## Phase 15 — Crystal Reports (high-risk requirement)
* [!] **15.1** Confirm the instructor's expected SAP Crystal Reports deliverable and environment.
  * *Status*: `[!]` Blocked
  * *Reqs*: REQ-20
  * *Deliverable*: Instructor confirmation.
  * *Acceptance*: Exact expectations are documented.
* [ ] **15.2** Investigate a supported Crystal Reports data-source approach.
  * *Status*: `[ ]`
  * *Deliverable*: ODBC CSV bridge proof of concept.
  * *Acceptance*: CSV/JSON exports map cleanly to a structured ODBC source.
* [ ] **15.3** Build an actual formatted Crystal Report if the available environment and licensing support it.
  * *Status*: `[?]`
  * *Deliverable*: `.rpt` template file.
  * *Acceptance*: The report opens, renders, and displays real QueueFlow data (CSV/JSON export alone is insufficient).

## Phase 16 — Quality assurance and integration
* [~] **16.1** ESLint, TypeScript, production build, and formatting/diff checks.
  * *Status*: `[~]` *(Root & mobile `tsc`, `eslint`, full Vitest, Next & Vite production builds, and `git diff --check` verified locally post-R4; re-verify post-R5 release edits)*
  * *Deliverable*: CI-ready commands.
  * *Acceptance*: `npm run lint` and `npm run build` pass with zero errors.
* [~] **16.2** End-to-end critical user journeys.
  * *Status*: `[~]` *(Prior `6.6.x` E2E verified pre-6.8.1; full post-R4 Web/APK/Firebase regression queued for `Phase R5`)*
  * *Deliverable*: Documented E2E validation.
  * *Acceptance*: A user can join, wait, be called, and review an event successfully.

## Phase 17 — Docker, CI/CD, and deployment
* [~] **17.1** Docker/container setup compatible with the chosen Next.js architecture.
  * *Status*: `[~]` *(Implemented locally; live/CI remote push open)*
  * *Reqs*: REQ-22
  * *Deliverable*: Multi-stage non-root `Dockerfile`, `.dockerignore`, and env-gated standalone `next.config.ts`.
  * *Acceptance*: Local `docker build` (`337MB` image, `nextjs` uid `1001`, clean secret scan) and `docker run` serve HTTP `200` on `GET /`.
* [~] **17.2** GitHub Actions for automated checks and build.
  * *Status*: `[~]` *(Implemented locally; awaiting authorized push/PR trigger on GitHub)*
  * *Reqs*: REQ-17, REQ-22
  * *Deliverable*: `.github/workflows/ci.yml` (least-privilege `contents: read`, SHA-pinned actions, `validate` + `docker` jobs).
  * *Acceptance*: YAML syntax verified and all CI parity checks (root & mobile lockfile typechecks/builds, `eslint`, full `vitest`) pass locally; live GitHub runner execution pending push.

## Phase 18 — Final university requirement audit and handover
* [ ] **18.1** Map every REQ-01 through REQ-23 to implementation files, test evidence, and demonstration steps.
  * *Status*: `[ ]`
  * *Deliverable*: Traceability report.
  * *Acceptance*: Every requirement has documented proof of satisfaction or explanation of gap.

---

## Unresolved Decisions (`[?]`) & Blockers (`[!]`)

These pending policy choices must be addressed by the user before related tasks can be fully implemented:

* **[?] DEC-01**: Whether a host may join their own event's queue.
* **[?] DEC-02**: Guest ticket transfer and recovery behavior.
* **[x] DEC-03 (Resolved for Event Comments v1 — owner-approved)**: Guest eligibility to comment and rate. Finalized policy for event comments (Task 9.1 / REQ-02): Public comment reading is enabled for everyone, including anonymous visitors; comment submission strictly requires a registered QueueFlow account (anonymous Firebase sessions are denied); registered hosts may post comments; enforced authoritatively on the server via tRPC (rejecting anonymous tokens) and backed by Firestore security rules. Rating submission policy remains governed under Task 9.3.
* **[?] DEC-04**: Appointment cancellation, rescheduling, and early check-in logic.
* **[x] DEC-05 (Resolved for Live Queue v1 — owner-approved)**: Ticket cancellation & terminal states. Attendee can cancel their own WAITING ticket; host can cancel any WAITING ticket. Neither can cancel CALLED tickets (must be resolved via Complete, Skip, or No-Show). CANCELLED, COMPLETED, SKIPPED, and NO_SHOW are terminal in v1 (no grace periods or reinstatement). Tickets are preserved with `resolvedAt`. Appointment cancellation deferred to Phase 8.
* **[?] DEC-06**: Chatbot placement in the UI.
* **[x] DEC-07 (Resolved for Live Queue v1 — owner-approved)**: SKIPPED vs NO_SHOW. Both states are kept distinct: SKIPPED = host deliberately skips called ticket; NO_SHOW = visitor called but did not appear. Resolving a CALLED ticket sets `Session.queueState.currentlyServingSequence = 0`. Token ordering remains immutable. Multi-queue policy deferred.
* **[?] DEC-08**: Instructor-Verification Flag: Whether every casual walk-in attendee must be forced through an SMS OTP gateway.
* **[x] DEC-09 (Session v1, narrow scope — owner-approved)**: Session creation/activation. Resolved for `RECURRING` live-queue events only: (A) the Session `sessions/{YYYY-MM-DD}` (date in the event timezone) is created lazily on the first valid walk-in join, inside the join transaction, via `ensureSession` (`src/server/queue/sessions.ts`); it never overwrites an existing Session or resets `nextSequence`; (B) empty `schedule.rules` = no operating-hours restriction; (C) outside operating hours / non-operating day / closed exception the join is rejected with no Session created and no Event or ticket state changed. Distinct `PRECONDITION_FAILED` messages for paused, ended and outside-hours. **Still unresolved (not decided, not implemented)**: ONE_TIME event session-date semantics; appointment session behavior; automatic session ending; a closed-to-new-joins state; ticket handling at closing; ticket cancellation / expiry / no-show policy (DEC-05, DEC-07); host "Open Queue" UI; whether PAUSED/ENDED should also gate appointments. **Assumption needing owner confirmation**: `schedule.rules[].dayOfWeek` uses JS numbering (0 = Sunday … 6 = Saturday; 7 is also accepted as Sunday) because the docs do not specify it; nothing writes rules yet.
* **[?] DEC-10**: Host eligibility for `events.create`. Architecture §4.2 requires verified hosts (email + phone OTP), but tasks 4.1/4.3/4.4 are not built. Interim owner decision: any Firebase-authenticated user (including anonymous) may create events via `protectedProcedure`; verified-identity gating is deferred and must be added when 4.3/4.4 land.
* **[?] DEC-11**: `hostDisplayName` source. Data model says copy from the host profile (4.7, not built). Interim owner decision: required form field stored by `events.create`.
* **[x] DEC-12 (Resolved with Phase 8 Appointment Creation Integration — owner-approved)**: Event operating mode and defaults at creation. Following completion of Phase 8 (8.1–8.5), `events.create` and `/host/new` support host selection between `LIVE_QUEUE` (Sequential Queue) and `APPOINTMENT` (Scheduled Appointments). Mode is fixed at creation and `supportedModes` strictly contains exactly one mode (`["LIVE_QUEUE"]` or `["APPOINTMENT"]`). For `LIVE_QUEUE`, defaults remain `defaultQueueConfig: { tokenPrefix: "A", startingSequence: 1, defaultServiceTimeMins: 8 }` and `schedule.rules: []`. For `APPOINTMENT`, the host configures operating days (0–6), daily hours (`startTime`, `endTime` where `endTime > startTime`), slot duration (15/30/45/60 mins), capacity per slot (>=1), advance booking horizon (>=1 days), and cancellation/rescheduling self-service policies, persisted to canonical `schedule.rules` and `defaultApptConfig` without `defaultQueueConfig`.
* **[x] DEC-13 (Canonical Intake Schema & Question Limits — owner-approved)**: Custom intake questions support two field types: `TEXT` and `DROPDOWN`. Question definitions (`IntakeQuestion`) require stable unique IDs, labels (1–120 trimmed characters), required flags, and for `DROPDOWN`, 2–10 unique trimmed options (1–60 characters each). Maximum 10 questions per event. `events.create` persists validated question schemas to `events/{eventId}.intakeSchema` for both `LIVE_QUEUE` and `APPOINTMENT` modes, defaulting to `[]`. Form builder will be implemented in `/host/new` initially; post-creation editing is deferred. Response snapshots (`IntakeResponseSnapshot`: `questionId`, `questionLabel`, `type`, `answer` up to 500 chars) are stored on tickets upon submission in later stages to ensure historical immutability.
* **[x] BLK-03 (resolved)**: Host dashboard "called tickets" listener (`sessionId ==`, `status ==`, `orderBy calledAt desc` on `events/{id}/tickets`) needed composite index `(sessionId ASC, status ASC, calledAt DESC)`. Added to `firestore.indexes.json` and deployed to `queueflow-6e2cb`; confirmed queryable.
* **[x] BLK-04 (resolved, found during Session v1 E2E)**: `tickets.joinQueue`'s existing duplicate-ticket check (`attendee.userId ==`, `sessionId ==`, `status in [WAITING, NEXT]`) failed on real Firestore with `FAILED_PRECONDITION` (missing composite index). Added `(attendee.userId ASC, sessionId ASC, status ASC)` on `tickets` (COLLECTION scope) to `firestore.indexes.json` and deployed it. Not in the originally approved index list; it adds no behavior and is required for any join to work.
* **[?] SEC-01**: Upstream dependency advisories: root `npm audit --omit=dev` shows 7 low/moderate transitive advisories (`fast-xml-parser`, `gaxios`/`google-gax`/`glob`) with `0` high/critical, plus dev-only advisories (e.g., `braces@3.0.3`); Mobile `npm --prefix mobile audit --omit=dev` has `0` advisories (`@grpc/grpc-js: 1.14.6` override in `R4-A`). Breaking upgrades rejected.
* **[!] BLK-01 (REQ-20)**: Crystal Reports environment and required deliverable expectations are pending instructor clarification. CSV/JSON export alone is not sufficient evidence.
* **[!] BLK-02 (REQ-01 / Task 1.2)**: Headless CLI diagram export tooling (e.g., Draw.io CLI / headless mxGraph renderer) is not available in the headless Linux environment. `database/erd/queueflow-erd.drawio` is fully reconciled and well-formed XML; binary PDF re-export (`database/erd/queueflow_erd.drawio.pdf`) requires opening the `.drawio` file in diagrams.net / Draw.io desktop and selecting File > Export as > PDF.

---

## Requirement Traceability

| ID | Title | Status | Tasks | Evidence |
|---|---|---|---|---|
| REQ-01 | REQ-01 — ERD | `[x]` Completed | 1.2 | Logical ERD reconciled in queueflow-erd.drawio; PDF re-export documented under BLK-02 |
| REQ-02 | REQ-02 — Real-Time Comments | `[x]` Completed | 9.1 | Dedicated comments tRPC router (comments.list, comments.post) with non-anonymous check (DEC-03), safe QueueFlow User fallback, firestore.rules public read and author/host update/delete, onSnapshot real-time listener with tRPC fallback, 500-char counter, host badging, and EventComments integration (24 tests: 15 server, 9 client; 737/737 suite pass; multi-client browser E2E verified) |
| REQ-03 | REQ-03 — Like/Dislike | `[x]` Completed | 9.2 | Dedicated announcements tRPC router (announcements.list, announcements.post, announcements.react) with transactional Like/Dislike transitions, real-time onSnapshot listeners, live counter badges without refresh, selected state styling, anonymous prompt, and host broadcast composer (27 tests: 18 server including concurrent Promise.all races, 9 client; 764/764 suite pass; multi-client browser E2E verified) |
| REQ-04 | REQ-04 — Real-Time Username Verification | `[x]` Completed | 4.6 | Root /usernames/{normalizedUsername} registry with Admin SDK isolation (firestore.rules), format validation, reserved name blocking, debounced UI feedback in registration and profile, and atomic transaction race-condition handling (12 server tests, 14 client tests) |
| REQ-05 | REQ-05 — Email and Phone Verification | `[x]` Completed | 4.3, 4.4 | Email verification verified in Task 4.3 with send/resend cooldown, reactive refresh, RouteGuard gate, and verifiedProcedure; Phone OTP verification for registered hosts verified in Task 4.4 with linkWithPhoneNumber, RecaptchaVerifier, 60s cooldown, authoritative ID token/Admin SDK verification, fail-closed getVerificationStatus, verifiedHostProcedure on events.create (DEC-10), and RouteGuard requireVerifiedHost gate (49 tests across Tasks 4.3 & 4.4, 604/604 suite pass; live Firebase SMS exchange in sandboxed browser BLOCKED due to container network isolation) |
| REQ-06 | REQ-06 — Multiple Text Boxes and Dropdown Lists | `[x]` Completed | 5.3 | Custom intake questions with text fields and dropdowns implemented across Stages 1–5: schema persistence, server validation & immutable snapshots, host form builder UI, attendee questionnaire UI, and ticket/dashboard response presentation |
| REQ-07 | REQ-07 — Interactive Rating | `[x]` Completed | 9.3 | Dedicated ratings router (ratings.getSummary, ratings.submit, ratings.listReviews) with transactional average & count recalculation, server-verified completed-ticket eligibility (anonymous & registered), 1–5 star interactive UI with comment and edit mode, real-time Firestore listeners, public review feed without attendee PII, and discovery card integration (25 tests: 17 server, 8 client; 789/789 suite pass; multi-client browser E2E verified) |
| REQ-08 | REQ-08 — Pagination | `[~]` Partially Implemented | 6.4, R4-D | Cursor pagination on REST discovery (`/api/v1/events`), Web `/events`, Mobile `ExploreScreen`, and `ratings.listReviews`; Comments capped without cursor and ticket/event history (`getMyTickets`) unpaginated |
| REQ-09 | REQ-09 — External Audio/Video Playback | `[~]` Implemented Locally | 14.1, R2 | Web `EventVideoEmbed.tsx` (Stage 3F.1 verified) and Mobile `youtube.ts` / `EventDetailScreen.tsx` (unit-tested; live APK WebView playback pending `Phase R5`) |
| REQ-10 | REQ-10 — Google Maps | `[~]` Implemented Locally | 6.2, R2-D | Web maps (local E2E verified) and Mobile `MobileDiscoveryMap`, `MobileEventVenueMap`, `MobileLocationPickerMap` (mock-tested; live Android WebView & `https://localhost/*` key restriction pending `Phase R5`) |
| REQ-11 | REQ-11 — Authentication Session | `[~]` Implemented Locally | 4.1, 4.2, 4.5 | Core Web & Mobile Auth sessions verified (`6.6.2`); post-6.8.1 Mobile push cleanup & verification additions pending rebuilt APK verify; `7.6B`/`DEC-02` open |
| REQ-12 | REQ-12 — On-Device Machine Learning | `[~]` Implemented Locally | 12.1-12.3, R3-B | Shared 3-tier TFJS predictor (`ml/features.ts`, `ml/predictor.ts`), schema-v2 telemetry, and lazy Web/Mobile integration unit-tested; live telemetry & APK runtime pending `Phase R5` |
| REQ-13 | REQ-13 — Image/File Upload and Cloud Storage | `[~]` Implemented Locally | 5.5, R1.1.2 | `storage.rules`, Web uploader, and Mobile `HostEventForm` orphan/post-save cleanup mocked/tested; live APK upload/delete verify pending `Phase R5` |
| REQ-14 | REQ-14 — Datepicker | `[x]` Completed *(tech variance)* | 8.1 | Custom accessible date/slot picker (`AppointmentSlotPicker.tsx`, `BookAppointmentScreen.tsx`) verified in `6.6.2` Production (instead of `react-datepicker`) |
| REQ-15 | REQ-15 — Animations | `[~]` Partially Implemented | 3.4 | Web `framer-motion` + `reducedMotion="user"` verified (Stage 3F.1); Mobile `framer-motion` parity deferred to `Phase R6` |
| REQ-16 | REQ-16 — CSS Framework | `[x]` Completed | 3.1 | Tailwind CSS v4 active and verified across Next.js Web and Capacitor Mobile production builds |
| REQ-17 | REQ-17 — Modern Development Workflow | `[~]` Implemented Locally *(GitHub Trigger Pending Push)* | 0.1, 17.2 | Git on `main`; `.github/workflows/ci.yml` authored with SHA-pinned actions (`v4.4.0`) and `contents: read`, YAML & local CI commands verified |
| REQ-18 | REQ-18 — GraphQL or Modern API Layer | `[~]` Implemented Locally *(Hardened R4)* | 13.1, R4-B, R4-C.1 | 7 domain routers active; `R4-B` removed test procedures (`AUD-15a`), added `.trim()` (`AUD-15b`) & rate limits (`AUD-12a`); `R4-C.1` fixed literal inference; live deploy pending `Phase R5` |
| REQ-19 | REQ-19 — RESTful API | `[~]` Implemented Locally *(Rate-Limited R4)* | 13.2, 13.3, R4-B | Core `/api/v1/events*` verified (`6.6.2`); `R4-B`/`R4-B.1` throttling & trusted IP extraction plus `/api/ai/*` pending live `Phase R5` verify |
| REQ-20 | REQ-20 — Crystal Reports | `[!]` Blocked | 15.1 - 15.3 | Clarification pending (`BLK-01`) |
| REQ-21 | REQ-21 — Modern Frontend Framework | `[~]` Implemented Locally *(Hardened R4)* | 0.1, 3.1, R4-C | Next.js `16.4.5` + React `19.3.0` + Capacitor `8.6.0` verified locally with root error boundaries (`R4-C`) & `R4-D` Mobile UX; live deploy pending `Phase R5` |
| REQ-22 | REQ-22 — Containerization and Deployment Pipeline | `[~]` Implemented Locally *(GitHub Trigger Pending Push)* | 17.1, 17.2 | Multi-stage `Dockerfile` + `.dockerignore` + env-gated `next.config.ts` standalone built & booted locally in `R3-C`; post-R4 Docker/GH Actions & Vercel deploy pending |
| REQ-23 | REQ-23 — Generative AI | `[~]` Implemented Locally | 11.1-11.5, R3-A | Server-side `/api/ai/chat`, `/api/ai/conversations`, `src/server/ai/*`, `ChatClient.tsx`, and `AiChatScreen.tsx` unit-tested locally; live provider & APK check pending `Phase R5` |

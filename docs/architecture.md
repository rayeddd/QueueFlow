# QueueFlow — Architecture (v2)

## 1. Architecture Overview

QueueFlow uses a Next.js-centered full-stack architecture running in a single cohesive application environment.

* **Primary Application Framework:** Next.js (App Router, TypeScript, React).
* **UI & Styling:** Tailwind CSS, Framer Motion, Lucide Icons, React Datepicker.
* **Database & Realtime Subscriptions:** Firebase Firestore (managed NoSQL with realtime snapshot listeners).
* **Identity & Authentication:** Firebase Authentication (Email/Password, Email Verification, Phone OTP, Anonymous Authentication).
* **Cloud Storage:** Firebase Storage (event cover photos and media).
* **Internal Type-Safe API:** tRPC (internal mutations, host actions, and admin tasks via Firebase Admin SDK; base context and auth/host-authorization middleware implemented, domain mutations planned for Phases 5–9).
* **Public & AI REST Endpoints:** Next.js Route Handlers (`app/api/` for AI chatbot proxy, public event queries, and data exports).
* **Client-Side Machine Learning:** TensorFlow.js (demonstration regression model for queue wait-time estimation, paired with a queuing baseline for cold-start events).
* **Mobile Packaging:** Capacitor (wrapping the responsive Next.js frontend into an installable Android/iOS mobile application).

The architecture deliberately avoids separate backends (e.g., FastAPI, Express), microservices, message queues (Redis, RabbitMQ), or complex event-sourcing infrastructure. All server logic runs within Next.js server components, tRPC procedures, and route handlers.

---

## 2. High-Level Architecture Diagram

```text
                               ┌────────────────────────────────────────────────────────┐
                               │                    QueueFlow Client                    │
                               │          (Next.js App Router / Capacitor Mobile)       │
                               └─────────┬──────────────────┬─────────────────┬─────────┘
                                         │                  │                 │
                         Real-Time Reads │    tRPC Internal │     REST & AI   │ Client-Side
                          (Live Tickets, │    Mutations     │     Endpoints   │ TFJS Model
                          Comments, Chat)│    (Join, Call)  │    (Chat, Pub)  │ (Wait-Time)
                                         ▼                  ▼                 ▼
                               ┌──────────────────┐ ┌───────────────┐ ┌───────────────┐
                               │ Firebase Client  │ │ Next.js tRPC  │ │ Next.js Route │
                               │       SDK        │ │    Router     │ │   Handlers    │
                               └─────────┬────────┘ └───────┬───────┘ └───────┬───────┘
                                         │                  │                 │
                                         │                  └────────┬────────┘
                                         │                           │ Firebase Admin SDK
                                         │ (Firestore Rules Enforced)│ (Bypasses Rules)
                                         ▼                           ▼
                               ┌──────────────────────────────────────────────┐
                               │             Firebase Platform                │
                               │  ┌───────────────┐ ┌──────────────────────┐  │
                               │  │   Firestore   │ │    Firebase Auth     │  │
                               │  │  (NoSQL DB)   │ │ (Anon, Email, Phone) │  │
                               │  └───────────────┘ └──────────────────────┘  │
                               │  ┌───────────────┐ ┌──────────────────────┐  │
                               │  │    Storage    │ │   Cloud Messaging    │  │
                               │  │  (Media/Imgs) │ │     (Push / FCM)     │  │
                               │  └───────────────┘ └──────────────────────┘  │
                               └──────────────────────────────────────────────┘
```

---

## 3. Data Access Boundaries: Firestore Client SDK vs. tRPC vs. REST

To avoid architectural ambiguity and redundant endpoints, data operations are strictly partitioned into three distinct channels:

### 3.1. Firestore Client SDK (`firebase/firestore`): Realtime/Passive Reads
Used in React client components strictly for **live read subscriptions** (`onSnapshot`). The physical document hierarchy follows the authoritative Data Model Specification (`docs/data-model.md`):

```text
/users/{userId}
/usernames/{normalizedUsername}
/events/{eventId}
  /sessions/{sessionId}
    /slots/{slotId}
  /tickets/{ticketId}
  /comments/{commentId}
  /announcements/{announcementId}
    /reactions/{userId}
  /ratings/{userId}
```

Client subscriptions read:
* Active session queue state and live waiting count (`events/{eventId}/sessions/{sessionId}`)
* Appointment slot capacity and current occupancy (`events/{eventId}/sessions/{sessionId}/slots/{slotId}`)
* Attendee's own ticket status updates (`events/{eventId}/tickets/{ticketId}`)
* Host's live board view of waiting tickets (`events/{eventId}/tickets` where `sessionId == S1` and `status == "WAITING"`)
* Live comment feed (`events/{eventId}/comments`)
* Live announcement reactions and like/dislike counts (`events/{eventId}/announcements` and `reactions`)
* *Security:* Directly guarded by client-side Firestore Security Rules (`firestore.rules`).

### 3.2. tRPC Router (`src/server/trpc`): Protected/Internal Mutations
Satisfies **REQ-18** (Modern typed API layer). Base framework and auth/host-authorization middleware implemented; domain mutations are planned for upcoming phases:
* `events.create`: Host event setup, location, and intake form definition (planned Phase 5).
* `queue.join`: Atomic sequential token issuance and intake response saving (planned Phase 7).
* `appointments.book`: Conflict-free slot reservation (planned Phase 8).
* `queue.callNext` / `queue.skip`: Host queue advancement with host authorization check (planned Phase 7).
* `queue.cancel`: Attendee ticket cancellation (planned Phase 7).
* `ratings.submit`: Review submission verifying ticket completion status (planned Phase 9).
* *Planned Execution:* Planned to run on the Next.js server via **Firebase Admin SDK** (`src/lib/firebase/admin.ts`), designed to ensure transactional integrity and eliminate race conditions once implemented.
* *Security Boundary Note:* The Firebase Admin SDK **completely bypasses Firestore Security Rules**. Therefore, server-side tRPC procedures and route handlers cannot rely on database security rules; they must explicitly enforce user authentication, permission authorization (e.g. host ownership validation via `authorizeEventHost`), and input validation (via Zod schemas) before reading or mutating Firestore documents.

### 3.3. Next.js Route Handlers (`src/app/api/`): REST, AI, and Export Endpoints
Satisfies **REQ-19** (RESTful API) and **REQ-23** (Generative AI):
* `POST /api/ai/chat`: AI chatbot assistant proxying requests to Google Gemini or OpenAI with server-side API keys.
* `GET /api/v1/events`: Public JSON list of active events for discovery/external consumers.
* `GET /api/v1/events/[id]/queue`: Public JSON snapshot of current queue depth and wait estimates.
* `GET /api/export/events/[id]`: Tabular CSV/JSON export for reporting and spreadsheet/ODBC analysis.

### 3.4. Frontend Responsibilities
The frontend application (Next.js client components) is strictly responsible for UI rendering and state management, including:
* Event discovery and map rendering
* Queue joining and appointment booking UI
* Realtime digital ticket status and wait-time display
* Host dashboard and dynamic intake forms
* Authentication UI and AI chatbot interface

---

## 4. Authentication, Authorization & Identity Model

### 4.1. Flat Role Model (Per-Event Authorization)
QueueFlow does not use fixed global account roles (`role: "host"` vs `role: "attendee"`). Every user can host events and attend other events.
* **Authorization Rule:** A user has host permissions for an event if and only if:
  $$\text{request.auth.uid} == \text{event.hostUserId}$$
* This check is enforced both in server-side tRPC procedures (via Firebase Admin SDK) and in Firestore Security Rules.

### 4.2. Phone Verification & REQ-05 Scope
To resolve the tension between frictionless no-install joining and **REQ-05** (Phone and Email Verification):
1. **Registered Users & Hosts:**
   * Email verification (`sendEmailVerification`) and Phone OTP verification (`signInWithPhoneNumber`) are **mandatory** during account registration and host onboarding. Hosts must be verified identities.
2. **No-Install Walk-In Attendees:**
   * Attendees provide their name and phone number on the intake form as contact and identification fields.
   * To maintain the core product promise of zero-friction walk-in access, Phone OTP verification is **optional** for casual line joining, but an interactive "Verify via Phone OTP" toggle is provided on the form to demonstrate the full Firebase Phone Auth OTP flow during testing and evaluation.
3. **Instructor-Verification Flag:**
   * Whether *every casual walk-in attendee* must be strictly forced through an SMS OTP gateway is flagged as an **open course policy question**. If the instructor demands 100% mandatory OTP for all tickets, the form toggle can be enforced globally.

### 4.3. Anonymous Authentication & Session Recovery
To prevent unauthenticated access vulnerabilities while supporting users who join via web links without an account:
1. **Anonymous Auth:** When an attendee navigates to `/join/[eventId]`, the client transparently authenticates via `signInAnonymously(auth)` if no session exists. Firebase Anonymous Auth acts as the **primary identity mechanism** for no-install attendees, provisioning a valid Firebase Auth `uid` used by Firestore Security Rules.
2. **Ticket Ownership Schema:** Tickets store attendee identity in an embedded map: `attendee: { userId: string, name: string, phone: string }`. Client read access in `firestore.rules` is strictly evaluated via `request.auth.uid == resource.data.attendee.userId`.
3. **Account Linking:** If an anonymous attendee later registers for a full account, their anonymous session is converted using Firebase's `linkWithCredential()`, preserving their ticket history.
4. **Future Server-Side Recovery (Optional):** Since anonymous UIDs can be lost if a user clears their browser cache or switches devices, server-side ticket recovery via tRPC will verify a SHA-256 `recoverySecretHash` stored on the ticket against a client `rawSecret` (stored in client `localStorage`). This is strictly a server-side recovery feature, NOT a mechanism used for direct Firestore Security Rule evaluation.

---

## 5. Queue Architecture & Realtime Concurrency

### 5.1. Atomic Sequential Token Generation (Planned)
In sequential queue mode, tokens must increment monotonically (e.g. `#A-1`, `#A-2`, `#A-3`) without collisions:
* Token issuance is designed to execute within a **Firestore Transaction** via Firebase Admin SDK in the planned `queue.join` tRPC mutation (Phase 7).
* The transaction will read the specific daily session document at `events/{eventId}/sessions/{sessionId}` (where `sessionId` represents the calendar date `YYYY-MM-DD` in the event's local IANA timezone).
* The session's `queueState` map (`nextSequence`, `currentlyServingSequence`, `activeWaitingCount`) is updated: `nextSequence` is incremented by 1, and `activeWaitingCount` is incremented by 1.
* The ticket is created in the subcollection at `events/{eventId}/tickets/{ticketId}` with `sessionId: sessionId`, `queueData: { tokenSequence: nextSequence, displayToken: "A-" + nextSequence }`, `status: "WAITING"`, and attendee information.
* This transactional design is specified to ensure that concurrent join requests never receive duplicate token numbers once implemented.

### 5.2. Correct Dynamic Queue Position Derivation
Static `queue_position` integers are **never** stored on ticket documents. Storing a static integer would cause an $O(N)$ write explosion whenever an earlier ticket is cancelled or skipped:
* **The Problem with Sequence Subtraction:** Computing $\text{Position} = \text{My Sequence} - \text{Serving Sequence}$ is mathematically incorrect whenever prior tickets have been cancelled, skipped, or marked as no-shows.
* **The Firestore-Native Solution:**
  1. The active session document maintains a live lightweight counter in `queueState`: `activeWaitingCount` (incremented on join, decremented on call, cancel, or skip) for discovery cards, session status displays, and host overviews.
  2. For the attendee's active ticket, the exact number of people waiting ahead in the current session is queried using Firestore's native **Aggregate Count Query**:
     $$\text{Active Ahead} = \text{COUNT}(\text{collection}('events/' + eventId + '/tickets').\text{where}('sessionId', '==', sessionId).\text{where}('status', '==', '\text{WAITING}').\text{where}('queueData.tokenSequence', '<', \text{myTicket.queueData.tokenSequence}))$$
  3. `queueData.tokenSequence` is used instead of `createdAt` because it represents the strictly monotonic, authoritative order generated by the transaction, avoiding microsecond timestamp ties.
  4. Firestore executes aggregate queries server-side without downloading individual documents, returning a single integer with ultra-low latency and minimal read cost. This query is supported by the composite index defined in `firestore.indexes.json` on `tickets` for `(sessionId ASC, status ASC, queueData.tokenSequence ASC)`.
  5. When an earlier ticket is cancelled, its status updates to `"CANCELLED"` ($O(1)$ write), and the session's `activeWaitingCount` is decremented in transaction; subsequent count queries immediately reflect the reduced wait count without modifying any other document.

---

## 6. Appointment Booking Architecture

### 6.1. Host Availability Configuration
Hosts define:
* Operating dates (date range or recurring weekdays)
* Daily service windows (e.g., 10:00 AM – 02:00 PM)
* Slot duration (e.g., 15 minutes)
* Concurrency limit (default: 1 person per slot)

### 6.2. Double-Booking Prevention via Deterministic Slot Documents (Planned)
To eliminate race conditions when multiple attendees attempt to reserve the same time window (planned for Phase 8):
1. In the authoritative data model, appointment slots are stored as deterministic documents under the session:
   * Path: `events/{eventId}/sessions/{sessionId}/slots/{slotId}`
   * `sessionId` represents the booking date (`YYYY-MM-DD`).
   * `slotId` represents the slot start time formatted as `HHmm` (e.g., `0900`, `0915`).
   * Slot document contains `{ startTime, endTime, capacity, currentOccupancy }`.
2. In the planned `appointments.book` tRPC procedure, a Firestore Transaction reads this deterministic slot document:
   * If `currentOccupancy >= capacity`, the transaction aborts with an immediate conflict error: `"This time slot has just been fully reserved. Please select another slot."`
   * If `currentOccupancy < capacity`, the transaction increments `currentOccupancy` by 1 and writes the appointment ticket at `events/{eventId}/tickets/{ticketId}` with `type: "APPOINTMENT"`, `sessionId: sessionId`, `apptData: { slotId, startTime, endTime }`, and `status: "BOOKED"`.
3. This design guarantees zero double-bookings without race conditions, accurately handles multi-capacity slots (`capacity > 1`), and aligns with the security rules that allow public reads on `slots/{slotId}` to view `currentOccupancy`.

---

## 7. Machine Learning Architecture (TensorFlow.js)

### 7.1. Model Definition & Academic Scope (REQ-12)
TensorFlow.js is the **proposed on-device implementation** for the required TensorFlow Lite/equivalent ML requirement (REQ-12), subject to instructor acceptance.

To ensure academic honesty, this model is explicitly designed and documented as a **demonstration regression model**:
* It is a lightweight neural network (`tf.sequential`) utilizing 4 normalized features: `queue_depth`, `rolling_avg_service_mins`, `time_of_day_fraction`, and `day_of_week_fraction`.
* The model is calibrated using synthetic queuing data; it **does not** represent a production-quality model trained on real-world telemetry.
* The model is packaged as a client-side bundle loaded asynchronously via dynamic `import('@tensorflow/tfjs')` so it never blocks the initial page load.

### 7.2. Cold-Start Queuing Baseline Fallback
In real-world usage, newly created events or cold queues have zero or insufficient historical throughput. A pure neural network produces unreliable results under cold start. Therefore, QueueFlow employs a **hybrid 2-tier estimation engine**:
1. **Tier 1 (Cold-Start Queuing Baseline):**
   * If fewer than 5 tickets have been completed for the current event session:
     $$\text{Estimated Wait} = \text{Active Ahead} \times (\text{event.default\_service\_mins} \lor 8\text{ mins})$$
   * Computed instantly with zero latency and 0 KB ML bundle overhead.
2. **Tier 2 (TensorFlow.js Inference):**
   * Once 5 or more completed ticket durations are recorded, the client feeds the features into the demonstration TensorFlow.js model, displaying the prediction as a refined range: `"~15–20 mins (ML-assisted)"`.
   * If the client device disables WebGL/WASM or fails to load the TFJS script, the system gracefully falls back to Tier 1 without user-facing errors.

---

## 8. Realtime, Notifications, and Web Joining

### 8.1. Realtime Behavior
No manual page refresh should be required. The application leverages Firestore's `onSnapshot` listeners to immediately propagate host state changes (calling the next ticket, posting announcements) to all connected clients natively.

### 8.2. Generative AI Architecture (REQ-23)
* **Endpoints:** Managed through the Next.js server route `POST /api/ai/chat`.
* **Security Principle:** API secret keys (`GEMINI_API_KEY` / `OPENAI_API_KEY`) reside exclusively in server-side environment variables and are never exposed to clients.
* **Functionality:** Answers attendee questions about wait status and helps hosts draft professional event descriptions.

### 8.3. Notification Architecture: Mobile Web vs. Installed App
Relying exclusively on silent background push notifications for non-installed mobile web users is technically infeasible because **iOS Safari blocks Web Push notifications** unless the web page is explicitly installed as a PWA to the iOS Home Screen.

QueueFlow implements a pragmatic, multi-tiered notification strategy:
1. **In-Tab Active Alerts (Guaranteed Across All Browsers):**
   * **Audible Alert:** When the ticket status transitions to `called` or `next_in_line`, an audible alert chime plays via HTML5 Audio.
   * **Visual Alert:** Framer Motion animated high-contrast banner with screen flash.
   * **Haptic Feedback:** Vibrates the device on supported browsers.
   * **Dynamic Document Title:** Updates browser tab title: `"🔔 YOUR TURN! Ticket #A-12"`.
2. **Web Notification API (Desktop / Android Chrome):**
   * If the user grants standard browser notification permissions, a system notification is dispatched when their turn is called.
3. **Capacitor Native Push (Installed App):**
   * For users who install the Android/iOS application, native push notifications are delivered via Firebase Cloud Messaging (FCM).

### 8.4. No-Install Web Joining
QueueFlow provides a seamless web-based joining flow (e.g., `queueflow.app/join/event123`). The no-install experience uses the exact same Next.js backend, Firestore data, and validation rules as the installed application, simply accessed via standard mobile browsers.

---

## 9. Pagination Architecture (REQ-08)

To comply with **REQ-08** while respecting Firestore's cursor-based architecture and real-time listener costs:
1. **Event History & Past Tickets (Static Collections):**
   * Paginated via tRPC queries using Firestore cursor pagination:
     `collection('events').orderBy('created_at', 'desc').startAfter(cursorTimestamp).limit(10)`.
   * tRPC returns `{ items, nextCursor }`, paired with TanStack Query's `useInfiniteQuery`.
2. **Realtime Event Comments (Live Discussion Feed):**
   * The active view subscribes via `onSnapshot` to the **latest 25 comments** only:
     `orderBy('timestamp', 'desc').limit(25)`.
   * A "Load Older Comments" button triggers an on-demand tRPC query fetching earlier historical comments via cursor without expanding the active real-time listener.

---

## 10. Security & Data Protection

### 10.1. General Security Principles & Server Security Boundaries
* **Firebase Admin SDK Rule Bypass:** The Firebase Admin SDK (`src/lib/firebase/admin.ts`) **completely bypasses Firestore Security Rules**. Therefore, all server-side tRPC procedures and Next.js route handlers must independently enforce authentication (validating ID tokens), host authorization (using `authorizeEventHost`), and input validation (using Zod schemas) before reading or mutating data.
* **Client SDK Isolation:** Direct client SDK calls (`firebase/firestore`) are restricted strictly to passive read operations and are rigidly bounded by `firestore.rules`. Direct client writes to events, sessions, slots, tickets, announcements, reactions, and ratings are denied (`allow write: if false;`).
* **Never Expose Private Keys:** Private service account keys and API keys (`GEMINI_API_KEY`, etc.) reside strictly in server environment variables.
* **Strict Ownership Validation:** Do not trust client-provided user IDs or authorization flags; all identities must be verified against `request.auth.uid` on the client or `ctx.user.uid` on the server.

### 10.2. Firestore Security Rules (`firestore.rules`)
The following rules represent the exact security model implemented and enforced on Cloud Firestore:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // --- HELPER FUNCTIONS ---
    function isAuthenticated() {
      return request.auth != null;
    }

    function isOwner(userId) {
      return isAuthenticated() && request.auth.uid == userId;
    }

    function getEvent(eventId) {
      return get(/databases/$(database)/documents/events/$(eventId));
    }

    function isEventHost(eventId) {
      let eventRef = /databases/$(database)/documents/events/$(eventId);
      return isAuthenticated()
        && exists(eventRef)
        && request.auth.uid == get(eventRef).data.hostUserId;
    }

    function isValidCommentText(text) {
      return text is string
        && text.trim().size() > 0
        && text.size() <= 2000;
    }

    // --- USERS ---
    // Protect private identity/contact fields. Updates happen via tRPC.
    match /users/{userId} {
      allow read: if isOwner(userId);
      allow write: if false;
    }

    // --- USERNAMES REGISTRY ---
    // Strict tRPC transactional registry. Clients cannot read or write directly.
    match /usernames/{username} {
      allow read, write: if false;
    }

    // --- EVENTS ---
    // Public read (includes hostDisplayName, but not private User fields). All writes via tRPC.
    match /events/{eventId} {
      allow read: if true;
      allow write: if false;

      // --- SESSIONS & SLOTS ---
      match /sessions/{sessionId} {
        allow read: if true; // Public to see queueState / effective configs
        allow write: if false; // Mutated via tRPC

        match /slots/{slotId} {
          allow read: if true; // Public to see currentOccupancy
          allow write: if false; // Mutated via tRPC
        }
      }

      // --- TICKETS (PII Protected) ---
      // Read allowed only for the ticket owner or the event host. All writes via tRPC.
      match /tickets/{ticketId} {
        allow read: if isAuthenticated() && (
          request.auth.uid == resource.data.attendee.userId ||
          isEventHost(eventId)
        );
        allow write: if false;
      }

      // --- COMMENTS (Hybrid) ---
      // Creation via tRPC. Updates and deletes remain client-native.
      match /comments/{commentId} {
        allow read: if true;

        allow create: if false; // Mutated via tRPC to securely derive author identity

        allow update: if isAuthenticated()
          && resource.data.authorId == request.auth.uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['text'])
          && isValidCommentText(request.resource.data.text);

        allow delete: if isAuthenticated() && (
          resource.data.authorId == request.auth.uid ||
          isEventHost(eventId)
        );
      }

      // --- ANNOUNCEMENTS & REACTIONS ---
      match /announcements/{announcementId} {
        allow read: if true;
        allow write: if false; // Mutated via tRPC

        match /reactions/{userId} {
          allow read: if true;
          allow write: if false; // Mutated via tRPC
        }
      }

      // --- RATINGS ---
      // Stored at events/{eventId}/ratings/{userId} (1 rating per user/event, editable via authenticated tRPC).
      // Client reads and writes are denied; public reviews are served via opaque tRPC output without PII.
      match /ratings/{userId} {
        allow read, write: if false;
      }
    }
  }
}
```

### 10.3. Cloud Storage Rules (`storage.rules` - Planned Phase 2 Task 2.3)
* Allows public read for event cover photos.
* Restricts uploads to authenticated hosts with strict file size limits ($\le 5\text{MB}$) and image MIME-type validation.

---

## 11. Crystal Reports Strategy (REQ-20)

* **Status:** **PROPOSED COMPATIBILITY STRATEGY PENDING INSTRUCTOR CONFIRMATION**.
* **Problem Analysis:** Crystal Reports is a legacy Windows-based desktop reporting tool that connects to relational databases via ODBC/OLE DB. Cloud Firestore and Next.js have no native Crystal Reports connectors.
* **Proposed Compatibility Strategy:**
  1. **Tabular Data Export Service (`src/server/services/reporting.ts`):**
     * An export endpoint (`GET /api/export/events/[id]`) transforms event ticket data, service durations, no-show rates, and ratings into standard tabular CSV and JSON formats.
  2. **ODBC Data Source Documentation (`reports/CRYSTAL_REPORTS_SETUP.md`):**
     * A setup guide documenting how the exported CSV file is configured as a standard ODBC Text Data Source in Windows, allowing an instructor or host to bind a Crystal Reports `.rpt` template directly to QueueFlow's exported data.
  3. **Instructor Verification:**
     * The student will present this ODBC/CSV bridge to the instructor for formal verification of whether it is an acceptable compatibility strategy for REQ-20, or if a specific standalone template file is demanded.

---

## 12. Project Structure & Deployment

### 12.1. Project Directory Structure
```text
QueueFlow/
├── src/
│   ├── app/                         # Next.js App Router (Pages & API routes)
│   ├── components/                  # Reusable UI Components
│   ├── lib/                         # Firebase SDK Singletons (Client & Admin) & ML (TensorFlow.js)
│   ├── server/                      # Server-Only Modules (Auth Verification, Host Authorization, tRPC Routers)
│   └── types/                       # Shared TypeScript Interfaces
├── firestore.rules                  # Firestore Security Rules
├── firestore.indexes.json           # Composite index definitions
├── storage.rules                    # Firebase Storage Security Rules
├── firebase.json                    # Firebase CLI configuration
├── capacitor.config.ts              # Capacitor mobile packaging configuration
├── docs/                            # Project documentation
├── reports/                         # Crystal Reports setup guide & export templates
├── public/                          # Static assets
└── package.json
```

### 12.2. GitHub Actions / CI-CD
The deployment architecture utilizes GitHub Actions for automated, reproducible continuous integration workflows. Automated pipelines will handle linting, type-checking, and testing prior to deployment to the selected hosting provider.

---

## 13. Architecture v2 Confirmation Matrix

| Component | Architecture v1 State | Architecture v2 Resolved State |
| :--- | :--- | :--- |
| **API Partitioning** | Vague overlap | Strict data access boundaries: Client SDK for live subscriptions, tRPC for mutations/admin, REST for AI & public endpoints. |
| **Attendee Identity** | Nullable `attendee_user_id` | Firebase Anonymous Auth serves as the primary identity, providing a valid UID for security rules; ownership tracked via embedded `attendee.userId` map. |
| **Phone OTP Scope** | Direct contradiction | Mandatory for registered hosts; optional demo toggle for walk-ins; marked for instructor clarification. |
| **Token Numbering** | Vulnerable to race conditions | Planned: Atomic increment on `Session.queueState` inside a Firestore Transaction via Firebase Admin SDK (`events/{eventId}/sessions/{sessionId}`, Phase 7). |
| **Appointment Slots** | Unspecified | Planned: Deterministic session slot subcollection paths (`events/{eventId}/sessions/{sessionId}/slots/{slotId}`) with transactional capacity checks (Phase 8). |
| **Queue Position** | Faulty subtraction formula | Dynamic derivation using Firestore native server-side Aggregate `count()` queries scoped to `(sessionId, status == "WAITING", queueData.tokenSequence < myTicket.queueData.tokenSequence)`. |
| **Wait-Time ML** | Heavy TFJS bundle, cold-start failure | 2-tier hybrid: cold-start queuing baseline + demonstration TFJS regression model with synthetic calibration. |
| **Notifications** | Relied on uninstalled iOS Safari push | In-tab audio buzzer, title flashing, vibration, and Capacitor native push for installed app. |
| **Pagination** | Missing backend specification | tRPC cursor pagination (`startAfter`) for history; latest-25 window for live comments. |
| **Crystal Reports** | Stalled / Blocked | Structured CSV/ODBC export bridge proposed, pending instructor confirmation. |
| **Security Files** | Missing | `firestore.rules`, `storage.rules`, and `firestore.indexes.json` defined as intended models. |

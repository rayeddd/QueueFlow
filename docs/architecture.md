# QueueFlow — Architecture (v2)

## 1. Architecture Overview

QueueFlow uses a Next.js-centered full-stack architecture running in a single cohesive application environment.

* **Primary Application Framework:** Next.js (App Router, TypeScript, React).
* **UI & Styling:** Tailwind CSS, Framer Motion, Lucide Icons, React Datepicker.
* **Database & Realtime Subscriptions:** Firebase Firestore (managed NoSQL with realtime snapshot listeners).
* **Identity & Authentication:** Firebase Authentication (Email/Password, Email Verification, Phone OTP, Anonymous Authentication).
* **Cloud Storage:** Firebase Storage (event cover photos and media).
* **Internal Type-Safe API:** tRPC (internal mutations, atomic operations, host actions, and admin tasks via Firebase Admin SDK).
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
Used in React client components strictly for **live read subscriptions** (`onSnapshot`):
* Live comment feed (`events/{id}/comments`)
* Live announcement reactions and like/dislike counts (`events/{id}/announcements`)
* Attendee's own ticket status updates (`tickets/{ticketId}`)
* Host's live board view of waiting tickets
* *Security:* Directly guarded by client-side Firestore Security Rules (`firestore.rules`).

### 3.2. tRPC Router (`src/server/trpc`): Protected/Internal Mutations
Satisfies **REQ-18** (Modern typed API layer). Used for internal application operations that require trusted execution, complex validation, or elevated database privileges:
* `events.create`: Host event setup, location, and intake form definition.
* `queue.join`: Atomic sequential token issuance and intake response saving.
* `appointments.book`: Conflict-free slot reservation.
* `queue.callNext` / `queue.skip`: Host queue advancement with host authorization check.
* `queue.cancel`: Attendee ticket cancellation.
* `ratings.submit`: Review submission verifying ticket completion status.
* *Execution:* Runs on the Next.js server via **Firebase Admin SDK** (`src/server/firebaseAdmin.ts`), guaranteeing transactional integrity and eliminating race conditions.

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
  $$\text{request.auth.uid} == \text{event.host\_user\_id}$$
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
2. **Account Linking:** If an anonymous attendee later registers for a full account, their anonymous session is converted using Firebase's `linkWithCredential()`, preserving their ticket history.
3. **Future Server-Side Recovery (Optional):** Since anonymous UIDs can be lost if a user clears their browser cache or switches devices, a future enhancement could implement server-side ticket recovery via tRPC using a cryptographically generated `ticket_secret` (stored in `localStorage`). This would be strictly a server-side recovery feature, NOT a mechanism used for direct Firestore Security Rule evaluation.

---

## 5. Queue Architecture & Realtime Concurrency

### 5.1. Atomic Sequential Token Generation
In sequential queue mode, tokens must increment monotonically (e.g. `#A-1`, `#A-2`, `#A-3`) without collisions:
* Token issuance is executed within a **Firestore Transaction** via Firebase Admin SDK in the `queue.join` tRPC mutation.
* The transaction reads the counter document at `events/{eventId}/meta/queue_state`.
* The counter `current_sequence` is incremented by 1, and the ticket is created with `token_sequence: next_sequence` and formatted `token_number: "A-" + next_sequence`.
* The transaction guarantees that concurrent join requests never receive duplicate token numbers.

### 5.2. Correct Dynamic Queue Position Derivation
Static `queue_position` integers are **never** stored on ticket documents. Storing a static integer would cause an $O(N)$ write explosion whenever an earlier ticket is cancelled or skipped:
* **The Problem with Sequence Subtraction:** Computing $\text{Position} = \text{My Sequence} - \text{Serving Sequence}$ is mathematically incorrect whenever prior tickets have been cancelled, skipped, or marked as no-shows.
* **The Firestore-Native Solution:**
  1. The event summary document maintains a live lightweight counter: `active_waiting_count` (incremented on join, decremented on call, cancel, or skip) for discovery cards and host overviews.
  2. For the attendee's active ticket, the exact number of people waiting ahead is queried using Firestore's native **Aggregate Count Query**:
     $$\text{Active Ahead} = \text{COUNT}(\text{collection}('tickets').\text{where}('event\_id', '==', eventId).\text{where}('status', '==', 'waiting').\text{where}('token\_sequence', '<', myTicket.token\_sequence))$$
  3. `token_sequence` is used instead of `created_at` because it represents the strictly monotonic, authoritative order generated by the transaction, avoiding microsecond timestamp ties.
  4. Firestore executes aggregate queries server-side without downloading individual documents, returning a single integer with ultra-low latency and minimal read cost.
  5. When an earlier ticket is cancelled, its status updates to `"cancelled"` ($O(1)$ write), and subsequent count queries immediately reflect the reduced wait count without modifying any other document.

---

## 6. Appointment Booking Architecture

### 6.1. Host Availability Configuration
Hosts define:
* Operating dates (date range or recurring weekdays)
* Daily service windows (e.g., 10:00 AM – 02:00 PM)
* Slot duration (e.g., 15 minutes)
* Concurrency limit (default: 1 person per slot)

### 6.2. Double-Booking Prevention via Deterministic Slot Keys
To eliminate race conditions when multiple attendees attempt to reserve the same time window:
1. Reserved slots are tracked using deterministic document IDs in a subcollection:
   * Path: `events/{eventId}/booked_slots/{YYYY-MM-DD_HHmm}`
2. In the `appointments.book` tRPC procedure, a Firestore Transaction attempts to create this slot document with `{ ticket_id, attendee_id, booked_at: FieldValue.serverTimestamp() }`.
3. If the document already exists, the transaction aborts with an immediate conflict error: `"This time slot has just been reserved. Please select another slot."`
4. If the transaction succeeds, the appointment ticket is generated. This guarantees zero double-bookings without pre-generating empty placeholder documents.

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

### 10.1. General Security Principles
* Never expose private API keys in client code.
* Validate all sensitive mutations on the server using tRPC.
* Enforce event-host authorization rigorously.
* Use Firebase Authentication exclusively for identity.
* Do not trust client-provided authorization flags.

### 10.2. Firestore Security Rules (`firestore.rules`)
These rules represent the intended security model enforced on the database, not merely decorative pseudocode:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Public event discovery and metadata
    match /events/{eventId} {
      allow read: if true;
      allow create, update, delete: if false; // Event mutations route through protected tRPC procedures using Firebase Admin SDK

      match /meta/{metaDoc} {
        allow read: if true;
        allow write: if false; // Only server Firebase Admin SDK can modify queue sequence
      }

      match /comments/{commentId} {
        allow read: if true;
        // User ID on the created document must strictly match the authenticated user
        allow create: if request.auth != null && request.resource.data.user_id == request.auth.uid;
        allow delete: if request.auth != null &&
          (request.auth.uid == resource.data.user_id || request.auth.uid == get(/databases/$(database)/documents/events/$(eventId)).data.host_user_id);
      }
    }

    // Private tickets
    match /tickets/{ticketId} {
      // Only the ticket owner or the event host may read the ticket data
      allow read: if request.auth != null &&
        (request.auth.uid == resource.data.attendee_user_id ||
         request.auth.uid == get(/databases/$(database)/documents/events/$(resource.data.event_id)).data.host_user_id);
      // Direct ticket mutation is disabled on the client; must use tRPC/Admin SDK
      allow create, update, delete: if false;
    }
  }
}
```

### 10.3. Cloud Storage Rules (`storage.rules`)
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
│   ├── lib/                         # Shared Client Singletons & ML (TensorFlow.js)
│   ├── server/                      # Server-Only Modules (Admin SDK, tRPC Routers)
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
| **Attendee Identity** | Nullable `attendee_user_id` | Firebase Anonymous Auth serves as the primary identity, providing a valid UID for security rules. |
| **Phone OTP Scope** | Direct contradiction | Mandatory for registered hosts; optional demo toggle for walk-ins; marked for instructor clarification. |
| **Token Numbering** | Vulnerable to race conditions | Atomic increment inside a Firestore Transaction via Firebase Admin SDK. |
| **Appointment Slots** | Unspecified | Deterministic document paths (`events/{eventId}/booked_slots/{YYYY-MM-DD_HHmm}`) with transactional existence checks. |
| **Queue Position** | Faulty subtraction formula | Dynamic derivation using Firestore native server-side Aggregate `count()` queries. |
| **Wait-Time ML** | Heavy TFJS bundle, cold-start failure | 2-tier hybrid: cold-start queuing baseline + demonstration TFJS regression model with synthetic calibration. |
| **Notifications** | Relied on uninstalled iOS Safari push | In-tab audio buzzer, title flashing, vibration, and Capacitor native push for installed app. |
| **Pagination** | Missing backend specification | tRPC cursor pagination (`startAfter`) for history; latest-25 window for live comments. |
| **Crystal Reports** | Stalled / Blocked | Structured CSV/ODBC export bridge proposed, pending instructor confirmation. |
| **Security Files** | Missing | `firestore.rules`, `storage.rules`, and `firestore.indexes.json` defined as intended models. |

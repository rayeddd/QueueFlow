# QueueFlow Data Model Specification

This document serves as the authoritative source of truth for the QueueFlow data model. It defines the conceptual domain entities, their physical Firestore representation, and the strict transactional logic required to implement the system securely.

## 1. Modeling Principles & Conceptual vs. Physical Distinction

QueueFlow distinguishes strictly between the **logical domain model** (representing real-world business concepts like Events and Sessions) and the **physical Firestore model** (optimized for NoSQL read patterns and transactional limits). 

* **Logical relationships** define business rules (e.g., a Ticket belongs to a Session).
* **Physical nesting** defines access patterns and security boundaries (e.g., Tickets are physically stored under Events to simplify host authorization rules).
* **The Academic ERD** (to be produced later) will reflect the *logical* domain model using standard Chen/UML notation, omitting Firestore-specific concurrency locks and physical embedding choices.

## 2. Locked Logical Entities & Relationships

* **User**: Represents a registered account (1 : N Events hosted, 1 : N Tickets participated).
* **Event**: The reusable master listing for a service (1 : N Sessions, 1 : N Comments, 1 : N Announcements).
* **Session**: A concrete occurrence of an Event on a specific date (1 : N Tickets).
* **Ticket**: The unified participation entity for an attendee in a Session.
* **Comment**: A user's public question or statement on an Event.
* **Announcement**: A host's broadcast message.
* **Reaction**: A user's LIKE/DISLIKE on an announcement.
* **Rating**: Post-completion feedback scoped 1 : 1 per `(Event, Attendee User)`.

## 3. Firestore Physical Hierarchy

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

## 4. Embedded Fields vs. Subcollections

To prevent N+1 query problems, tightly coupled value objects are embedded:
* **Embedded in Event**: Schedule, Schedule Exceptions, Default Queue Config, Default Appt Config, Location, Intake Form Schema.
* **Embedded in Session**: Snapshotted Effective Configs, Queue State.
* **Embedded in Ticket**: Attendee Snapshot, Intake Response Snapshot.
* **Subcollections**: Sessions, Slots, Tickets, Comments, Announcements, Reactions, Ratings (due to unbounded growth or strict concurrency locking).

## 5. Complete Firestore Document Schemas

### 5.1. Users & Usernames
* **`users/{userId}`**
  * `displayName`: string
  * `email`: string
  * `phoneNumber`: string (optional)
  * `createdAt`: timestamp
* **`usernames/{normalizedUsername}`** (Uniqueness Registry)
  * `uid`: string
  * `createdAt`: timestamp

### 5.2. Events
* **`events/{eventId}`**
  * `hostUserId`: string (Ref to users)
  * `hostDisplayName`: string (Denormalized public display name)
  * `title`: string
  * `description`: string
  * `category`: string (Enum)
  * `coverImageUrl`: string (Firebase Storage URL - REQ-13)
  * `youtubeVideoUrl`: string (optional - REQ-09)
  * `status`: string (DRAFT, ACTIVE, ARCHIVED)
  * `location`: map (geospatial and address metadata)
    * `placeName`: string (required trimmed venue or business name, 1–120 chars)
    * `address`: string (optional street address, max 250 chars)
    * `lat`: number (optional finite latitude, -90 to 90; strictly paired with `lng`)
    * `lng`: number (optional finite longitude, -180 to 180; strictly paired with `lat`)
    * `type`: string (ONE_TIME, RECURRING)
    * `timezone`: string (IANA)
    * `rules`: array<map> (e.g., `{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }`)
    * `exceptions`: array<map> 
      * Closed exception: `{ date: "2026-12-25", isClosed: true }`
      * Overridden hours exception: `{ date: "2026-10-15", isClosed: false, operatingHours: { start: "10:00", end: "14:00" } }`
  * `defaultQueueConfig`: map (tokenPrefix, startingSequence, defaultServiceTimeMins, capacity, gracePeriodMins)
  * `defaultApptConfig`: map (slotDurationMins, capacityPerSlot, advanceBookingDays, allowCancellation, allowRescheduling)
  * `intakeSchema`: array<map> (up to 10 host-configured intake questions; defaults to `[]`)
    * `id`: string (stable unique identifier, e.g., `"q_abc123"`, max 50 chars)
    * `type`: string (`"TEXT"` or `"DROPDOWN"`)
    * `label`: string (trimmed question prompt, 1–120 chars)
    * `required`: boolean (whether attendee must provide an answer)
    * `options`: array<string> (for `"DROPDOWN"`: 2–10 unique trimmed options, 1–60 chars each; omitted for `"TEXT"`)
  * `createdAt`, `updatedAt`: timestamp

### 5.3. Sessions & Slots
* **`events/{eventId}/sessions/{sessionId}`** (ID = YYYY-MM-DD. The deterministic Session ID date is explicitly based on the Event's local IANA timezone calendar date, not UTC.)
  * `eventId`: string
  * `date`: string (YYYY-MM-DD)
  * `status`: string (SCHEDULED, ACTIVE, PAUSED, ENDED)
  * `effectiveQueueConfig`: map (Snapshotted from Event) - *omitted in APPOINTMENT mode*
  * `effectiveApptConfig`: map (Snapshotted from Event) - *omitted in LIVE_QUEUE mode*
  * `queueState`: map (nextSequence, currentlyServingSequence, activeWaitingCount) - *omitted in APPOINTMENT mode; slot capacity is tracked per-slot in the slots subcollection*
  * `createdAt`, `updatedAt`: timestamp
* **`events/{eventId}/sessions/{sessionId}/slots/{slotId}`** (ID = HHmm)
  * `startTime`: timestamp
  * `endTime`: timestamp
  * `capacity`: number
  * `currentOccupancy`: number

### 5.4. Unified Ticket
* **`events/{eventId}/tickets/{ticketId}`**
  * `type`: string (LIVE_QUEUE | APPOINTMENT)
  * `sessionId`: string
  * `attendee`: map (userId [optional], name, phone, email [optional])
  * `recoverySecretHash`: string (SHA-256 hash for anon recovery)
  * `intakeResponses`: array<map> (Snapshotted attendee answers: `questionId`, `questionLabel`, `type`, `answer` max 500 chars, `options` [optional array of strings for DROPDOWN interpretation])
  * `status`: string (See state machines below)
  * `queueData`: map (tokenSequence, displayToken) - *null if Appt*
  * `apptData`: map (slotId, startTime, endTime, displayTime, date, timezone) - *null if Queue*
  * `rescheduledFromTicketId`: string (optional)
  * `rescheduledToTicketId`: string (optional)
  * `createdAt`: timestamp
  * `calledAt`: timestamp (Queue only)
  * `checkedInAt`: timestamp (Appt only, set on check-in)
  * `completedAt`: timestamp (Appt only, set on completion)
  * `noShowAt`: timestamp (Appt only, set on no-show)
  * `resolvedAt`: timestamp (Queue: Completed/Cancelled/No-show/Skipped; Appt: Completed/No-show/Cancelled)
  * `updatedAt`: timestamp (Set on lifecycle mutations)

### 5.5. Social & Feedback
* **`events/{eventId}/comments/{commentId}`**
  * `authorId`: string
  * `authorDisplayName`: string
  * `text`: string
  * `createdAt`: timestamp
* **`events/{eventId}/announcements/{announcementId}`**
  * `authorId`: string
  * `targetSessionId`: string (optional)
  * `text`: string
  * `metrics`: map (likeCount, dislikeCount)
  * `createdAt`: timestamp
* **`events/{eventId}/announcements/{announcementId}/reactions/{userId}`**
  * `type`: string (LIKE | DISLIKE)
* **`events/{eventId}/ratings/{userId}`** (One editable rating per attendee UID per event)
  * `userId`: string (authenticated attendee UID)
  * `eventId`: string
  * `ticketId`: string (server-verified `COMPLETED` ticket reference; never exposed publicly)
  * `score`: integer (1–5)
  * `comment`: string | null (optional, max 500 chars)
  * `createdAt`: timestamp
  * `updatedAt`: timestamp

## 6. Ticket State Machines

**Live Queue:**
`WAITING` $\rightarrow$ `NEXT` $\rightarrow$ `CALLED` $\rightarrow$ (`COMPLETED` | `SKIPPED` | `NO_SHOW`)
*Terminal alternative:* `WAITING/NEXT` $\rightarrow$ `CANCELLED`

**Appointment:**
- `BOOKED` $\rightarrow$ `CHECKED_IN` $\rightarrow$ `COMPLETED` (Terminal)
- `BOOKED` $\rightarrow$ `NO_SHOW` (Terminal)
- `BOOKED` $\rightarrow$ `CANCELLED` (Terminal)
- `BOOKED` $\rightarrow$ `RESCHEDULED` (Terminal for old ticket, links to new `BOOKED` ticket)

*Appointment Lifecycle Rules & Invariants (Phases 8.4 - 8.5)*:
- Strictly separated from Live Queue states: never uses `WAITING`, `NEXT`, `CALLED`, or `SKIPPED`.
- Host-authorized mutations: only authorized event hosts (`ctx.user.uid === event.hostUserId`) can check in, complete, or mark an appointment as no-show.
- Cancellation authorization: authorized hosts or ticket attendees (provided `allowCancellation !== false`) can cancel.
- Rescheduling authorization: authorized hosts or ticket attendees (provided `allowRescheduling !== false`) can reschedule.
- State guards:
  - `BOOKED` allows `CHECKED_IN`, `NO_SHOW`, `CANCELLED`, or `RESCHEDULED`. Direct completion is rejected.
  - `CHECKED_IN` allows `COMPLETED`. Reverting to `BOOKED` or transitioning to `NO_SHOW`, `CANCELLED`, or `RESCHEDULED` is rejected.
  - `COMPLETED` is terminal.
  - `NO_SHOW` is terminal.
  - `CANCELLED` is terminal.
  - `RESCHEDULED` is terminal.
- Capacity management: cancellation and rescheduling release the old slot capacity immediately by decrementing `currentOccupancy`. Rescheduling reserves the target slot atomically.
- Idempotency: repeated requests for already-applied target transitions return idempotent success.
- Server-authoritative timestamps: `checkedInAt`, `completedAt`, `noShowAt`, `cancelledAt`, and `resolvedAt` use server timestamps without altering `createdAt`.

## 7. Anonymous Ticket Recovery Mechanism
To prevent PII exposure in URLs while supporting transient anonymous users:
1. Client generates a 32-character `rawSecret`.
2. Backend stores SHA-256 `recoverySecretHash` on the Ticket.
3. Client stores `rawSecret` in `localStorage`.
4. To recover, client submits a **POST request via tRPC** containing the `ticketId` and `rawSecret`.
5. Backend hashes the secret, verifies it against the DB, and securely attaches the Ticket to the new anonymous Firebase Auth UID.

## 8. Concurrency & Transactions

**Queue Concurrency:**
tRPC transaction reads `Session.queueState`. 
* When a queue ticket enters the active waiting pool, the transaction increments `nextSequence` and `activeWaitingCount`. 
* When a waiting queue ticket leaves the pool (e.g., is cancelled, or advanced out of waiting to called/skipped), a transaction decrements `activeWaitingCount`. 
This behaves consistently with the queue state machine without introducing a separate counter system. It writes the updated Session and creates/updates the Ticket. The potential write-contention/hotspot issue is ~1 write/sec per session, which is highly acceptable for QueueFlow's expected university-project scale (clinics, offices, university services, small events).

**Appointment Booking Concurrency:**
tRPC transaction reads the deterministic slot document (`slots/HHmm`). If `currentOccupancy < capacity`, it increments the occupancy and writes the Ticket. This physically guarantees zero double-bookings.

**Appointment Rescheduling:**
A transaction transitions the Old Ticket to `RESCHEDULED` and sets `rescheduledToTicketId = newTicketId`. It creates the New Ticket as `BOOKED` and sets `rescheduledFromTicketId = oldTicketId`.

## 9. Server-Side Authorization & Security Boundaries
* **Firestore Rules:**
  * `events`: Public read only. Direct client create/update/delete DENIED (`allow write: if false;`).
  * `tickets`, `slots`, `ratings`: `allow write: if false;` (Mutations strictly via backend tRPC / Admin SDK).
  * `tickets` read: `request.auth.uid == attendee.userId` OR `request.auth.uid == hostUserId`.
* **tRPC Validation:**
  * **Event Mutations:** Handled exclusively via tRPC $\rightarrow$ Firebase Admin SDK. Because the Admin SDK bypasses Firestore Rules, tRPC must explicitly perform host authorization before creating or modifying Event documents.
  * **Ratings:** Server (`ratings.submit`) verifies caller is not the event host (`hostUserId !== callerUid`), holds an event-scoped `COMPLETED` ticket (`events/{eventId}/tickets`), writes/updates `events/{eventId}/ratings/{userId}` atomically, and updates `ratingMetrics`. Public `ratings.listReviews` responses strip `userId`, `email`, and `ticketId` and emit opaque non-identifying review IDs.
  * **Joining:** Server verifies session is `ACTIVE` and slot has capacity.

## 10. Query Patterns, Indexes, & Pagination
* **My Tickets:** Collection Group Query on `tickets` where `attendee.userId == uid`. (Requires index).
* **Host Active Tickets:** Query `events/{eventId}/tickets` where `sessionId == S1` and `status == WAITING`.
* **Pagination:** Cursor-based (`startAfter`) for comments, ratings, and ticket history. Offset pagination is prohibited.

## 11. Denormalization Rules
* **No Event Data on Ticket:** Event `title` and `coverImage` are NOT denormalized onto the Ticket. The UI will rely on React Query / client-side caching to fetch Event details, avoiding backend sync complexity.
* **Author Name on Comment:** `authorDisplayName` is denormalized to avoid N+1 queries when rendering comment threads.
* **Host Name on Event:** `hostDisplayName` is denormalized onto the Event to protect the private `/users` collection.
  * When an Event is created, `hostDisplayName` is copied from the host's current public profile.
  * Host profile/display-name changes are handled strictly through tRPC. If the host changes their display name, the server updates the `hostDisplayName` field on the host's Events accordingly.
  * `hostUserId` remains the authoritative, immutable identity reference.

## 12. Conceptual $\rightarrow$ Firestore $\rightarrow$ ERD Mapping

| Conceptual Domain | Physical Firestore Storage | Logical ERD Treatment |
| :--- | :--- | :--- |
| **User** | Root `users` | **Entity** |
| **Username Registry**| Root `usernames` | *Implementation detail (Omit)* |
| **Event** | Root `events` | **Entity** |
| **Schedule** | Embedded in `events` | **Composite Attribute** |
| **Session** | Subcollection `sessions` | **Weak Entity** |
| **Appt Slot** | Subcollection `slots` | *Concurrency Lock (Omit)* |
| **Ticket** | Subcollection `tickets` | **Weak Entity** (Relates to Session)|
| **Configs & Schema** | Embedded in `events`/`sessions` | **Attributes** |
| **Intake Response** | Embedded in `tickets` | **Composite Attribute** |
| **Comment** | Subcollection `comments` | **Weak Entity** |
| **Announcement** | Subcollection `announcements` | **Weak Entity** |
| **Reaction** | Subcollection `reactions` | **Many-to-Many Relationship** |
| **Rating** | Subcollection `ratings/{userId}` | **Weak Entity** (1:1 per Event/Attendee) |

## 13. Requirements Coverage

| Requirement | Handled By |
| :--- | :--- |
| **REQ-01 (ERD)** | Standard conceptual mapping (Section 12). |
| **REQ-02 (Comments)** | `comments` subcollection + `onSnapshot`. |
| **REQ-03 (Likes)** | `metrics` map + `reactions` subcollection. |
| **REQ-04 (Usernames)** | `usernames` transactional root collection. |
| **REQ-05 (Verification)** | Firebase Auth + User profile fields. |
| **REQ-06 (Forms)** | `intakeSchema` and `intakeResponses` snapshot array. |
| **REQ-07 (Ratings)** | `ratings/{userId}` with strict tRPC validation, host self-rating denial & opaque public review output. |
| **REQ-08 (Pagination)** | Firestore `startAfter` cursors. |
| **REQ-09 (Audio/Video)** | `events.youtubeVideoUrl` embedded field + UI chimes. |
| **REQ-10 (Maps)** | `events.location` embedded coordinate map. |
| **REQ-11 (JWT)** | Firebase Auth identity tokens. |
| **REQ-12 (TF Lite / ML)**| The data model provides the historical data (queue state, ticket timestamps) required by the later TensorFlow.js implementation. |
| **REQ-13 (Cloud Storage)**| `events.coverImageUrl` referencing Firebase Storage. |
| **REQ-14 (Datepicker)** | `sessions.date` + `schedule.exceptions`. |
| **REQ-15 & 16 (UI/CSS)** | Handled by frontend. |
| **REQ-17 & 22 (CI/CD)** | Handled by infrastructure. |
| **REQ-18 (Modern API)** | tRPC server-side transactions. |
| **REQ-19 (REST APIs)** | Next.js API Routes exposing active events. |
| **REQ-20 (Crystal Rep.)** | ODBC CSV exports generated from Tickets & Ratings. |
| **REQ-21 (Frameworks)** | Next.js / Capacitor frontend stack. |
| **REQ-23 (Gen AI)** | Read-only AI queries against Event/Session metadata. |

## 14. Remaining Assumptions & Pending Confirmations

1. **TensorFlow.js Equivalence (REQ-12):** The data model does not satisfy this requirement by itself, but provides the necessary historical training data. It remains assumed that the later TensorFlow.js web implementation will be accepted by the instructor as equivalent to TensorFlow Lite.
2. **Crystal Reports Strategy (REQ-20):** It is assumed that exporting the rich tabular relational data (Events + Sessions + Tickets + Ratings) to a structured CSV and providing a Windows ODBC Text Data Source guide satisfies the core data-reporting requirement without needing direct NoSQL-to-Crystal integration.
3. **Database Hotspot Assumption:** The transactional queue token allocation assumes standard university-level traffic (e.g., maximum ~1-2 joins per second per specific event). Distributed counters are intentionally excluded to keep the architecture pragmatically scoped.

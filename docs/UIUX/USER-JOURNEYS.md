# QueueFlow User Journeys

This document defines the core user journeys for QueueFlow, detailing the workflows, outcomes, failure states, and unresolved policies. It is a foundational product architecture document and does not prescribe the final page inventory or UI layouts.

## User Roles
QueueFlow operates with two primary role categories:
1. **Visitor:** An individual interacting with an event/service. Visitors can operate in two account states:
   * **Guest:** Joins via a web link without creating an account or installing the app.
   * **Authenticated Visitor:** Registered user with a persistent session. Note that Firebase Authentication establishes identity, but does not alone authorize access to a specific event, ticket, or staff operation.
2. **Staff / Administrator:** An explicitly authorized user responsible for managing events and operating queues. Staff access must be checked against event-level permissions on the server; do not assume every staff member has unrestricted administrative access.

---

## 1. Visitor Journeys

### 1.1 Discover a Service/Event
* **Goal:** Find an active event or service using search, filters, or geographic location.
* **Preconditions:** Events exist and are public or discoverable by the user.
* **Main flow:**
  1. Visitor views the event discovery interface.
  2. Visitor browses or searches events, potentially utilizing map-based discovery (REQ-10).
  3. Visitor selects an event to view details, current queue status, and availability.
* **Alternate paths:** Visitor arrives directly via a shared URL/QR code.
* **Failure & Recovery States:** Event not found or deleted (display clear error state).
* **Success Outcome:** Visitor can view event details and decide to join a queue or book an appointment.
* **Relevant Requirements:** REQ-10 (Google Maps).

### 1.2 Join a Walk-in Queue
* **Goal:** Secure a position in a live sequential queue.
* **Preconditions:** The event must be active, open to walk-ins, and the user must not already hold an active, conflicting ticket for the exact same queue.
* **Main flow:**
  1. Visitor initiates the join process.
  2. Visitor completes the host-configured intake form (REQ-06).
  3. Visitor submits the request.
  4. System generates a sequential token (e.g., `#A-12`).
  5. Visitor receives a digital ticket indicating their queue position.
* **Alternate paths:** Guest user provides necessary contact info instead of relying on an authenticated profile.
* **Failure & Recovery States:**
  * *Queue full:* System rejects the request if the maximum queue capacity is reached.
  * *Queue lifecycle constraints (Recommended Defaults):*
    * **Closed to new joins:** Reject new join requests while allowing existing tickets to progress normally.
    * **Paused:** Stop accepting new joins and temporarily suspend calling the next visitor. Preserve existing tickets and queue order. Clearly communicate the pause and ticket status to visitors.
  * *Concurrent request conflict / Timeout:* The UI must not blindly retry a timed-out join operation. It must first check the authoritative outcome to verify if a ticket was successfully created, ensuring a timeout recovery check cannot accidentally create duplicate tickets.
  * *Duplicate join attempt:* System rejects the request if the visitor already holds an active ticket for this exact same queue, preventing repeat submissions.
* **Authorization Considerations:** Guest ticket access requires a secure mechanism (e.g., a secure token/URL); knowing a name or phone number alone must not grant access to private ticket information. Sensitive intake data must only be exposed to authorized users.
* **Success Outcome:** Visitor holds a valid, uniquely identifiable digital ticket.
* **Relevant Requirements:** REQ-06.
* **Unresolved Decisions:**
  * What happens to existing tickets during exceptional closures? Do not silently infer this behavior; keep exceptional cases unresolved until a policy is explicitly chosen.
  * Can a user hold multiple active tickets across *different* queues concurrently within the same overall event?
  * How can a Guest recover access to their ticket reference if they accidentally close their browser session?

### 1.3 Track Queue Status via Realtime Updates
* **Goal:** Monitor queue progression, token number, and estimated wait time.
* **Preconditions:** Visitor has a valid digital ticket.
* **Main flow:**
  1. Visitor views their digital ticket. The ticket screen is the primary source of truth for queue status.
  2. Ticket dynamically updates position, state, and wait estimates in real time. Wait time estimates are generated via on-device ML (REQ-12).
  3. *Notification Policy (Recommended Default):* Provide in-app alerts when the ticket interface is active. Browser notifications and native push may supplement in-app alerts where supported and permitted. Do not promise SMS, automated phone calls, or guaranteed notification delivery unless those capabilities are implemented.
* **Alternate paths:** Visitor closes the app/browser; the backend passively tracks the ticket, or alternative communication methods are used where implemented.
* **Failure & Recovery States:**
  * *Lost connection / Stale data:* UI must explicitly indicate that data may be stale and attempt to reconnect. Stale realtime data must not be represented as current.
  * *Failed UI update:* A failed UI update should trigger reconciliation with the authoritative state.
* **Authorization Considerations:** Visitor can only view their own specific ticket details and aggregated public queue status.
* **Success Outcome:** Visitor remains accurately informed of their status up to the point of service. Estimated waiting times are presented as estimates, not guarantees.
* **Relevant Requirements:** REQ-12.

### 1.4 Receive a Call and Complete Service
* **Goal:** Transition from waiting to being served, and finalize the interaction.
* **Preconditions:** Visitor is waiting and eligible to be called by staff.
* **Main flow:**
  1. Staff calls the visitor.
  2. Visitor's UI updates to "Called" with relevant instructions.
  3. Visitor meets staff and receives service.
  4. Staff marks the ticket as "Completed".
* **Alternate paths:**
  * *Missed Call / No-Show:* Visitor does not arrive. Staff marks the ticket as a "No-show" or "Skipped". *Recommended Default:* A missed call must not automatically rejoin or reorder a visitor.
* **Failure & Recovery States:**
  * *UI fails to update:* Alternative communication methods serve as a fallback.
* **Success Outcome:** Service is delivered, and the ticket's lifecycle status is updated to completed. (The ticket data is preserved for history/reporting, not permanently deleted).
* **Unresolved Decisions:** Keep recovery options, grace periods, and penalties for missed calls unresolved until explicitly decided.

### 1.5 Book and Manage a Scheduled Appointment
* **Goal:** Secure a specific date and time slot for a future service.
* **Preconditions:** Event supports appointments, and slots are available.
* **Main flow:**
  1. Visitor views the datepicker (REQ-14) and selects an available slot.
  2. Visitor completes the intake form.
  3. Visitor submits the booking request.
  4. System transactionally secures the slot.
  5. Visitor receives a confirmed digital appointment ticket.
* **Alternate paths:** None. Appointments do not automatically join the walk-in queue.
* **Failure & Recovery States:**
  * *Double booking conflict:* Transaction fails if another user secures the slot simultaneously. System explicitly rejects the booking. A timed-out booking attempt must verify authoritative state before retrying.
* **Authorization Considerations:** Backend must rigorously validate slot availability in a transaction.
* **Success Outcome:** A uniquely secured appointment time without double-booking.
* **Relevant Requirements:** REQ-06, REQ-14.
* **Unresolved Decisions:** Can appointments be cancelled, rescheduled, checked-in early, or converted into walk-in queue entries?

### 1.6 Register, Sign In, and Verify Identity
* **Goal:** Create a persistent account, verify credentials, and maintain a session.
* **Preconditions:** User is currently unauthenticated or a guest. Guest access is not unnecessarily blocked by account creation.
* **Main flow:**
  1. User enters desired credentials (email or phone).
  2. User completes OTP or email verification (REQ-05).
  3. User enters a desired username.
  4. System verifies username availability in real time (REQ-04).
  5. Account is provisioned and authenticated session begins (REQ-11).
* **Alternate paths:** A guest visitor converts to an authenticated user after joining a queue.
* **Failure & Recovery States:**
  * *Expired OTP / Invalid code:* Clear inline error prompting the user to request a new code.
  * *Username taken:* Inline validation prevents submission.
  * *Guest conversion conflict:* Converting a guest to an account must securely preserve and attach their existing ticket to the new account without duplicating or orphaning the queue entry.
* **Authorization Considerations:** Standard Firebase Authentication applies, but establishing identity does not alone authorize specific event actions.
* **Success Outcome:** User has a secure, verified, persistent identity.
* **Relevant Requirements:** REQ-04, REQ-05, REQ-11.

### 1.7 Participate in Comments and Like/Dislike Interactions
* **Goal:** Engage with event announcements or community discussions.
* **Preconditions:** Event has announcements/comments enabled. User meets eligibility requirements.
* **Main flow:**
  1. Visitor reads announcements.
  2. Visitor toggles a Like/Dislike interaction (REQ-03) or submits a comment (REQ-02).
  3. Interaction is saved, and UI updates.
* **Failure & Recovery States:**
  * *Failed or repeated submission:* UI reverts state or displays an error if the backend rejects the comment/like. Authoritative state must be checked to prevent duplicate submissions.
* **Success Outcome:** Feedback is securely saved and visible to the community in real time.
* **Relevant Requirements:** REQ-02, REQ-03.
* **Unresolved Decisions:** Are Guest users permitted to comment, like, or dislike, or is this restricted to Authenticated users?

### 1.8 Submit Event Ratings
* **Goal:** Provide feedback on a completed service experience.
* **Preconditions:** Visitor has a completed ticket for the event.
* **Main flow:**
  1. Visitor submits a 1-5 star rating and optional text feedback (REQ-07).
  2. Host dashboard aggregates the new rating.
* **Authorization Considerations:** Only users with a completed ticket for that specific event can submit a rating.
* **Success Outcome:** Feedback is securely logged for host review.
* **Relevant Requirements:** REQ-07.
* **Unresolved Decisions:** Are Guest users eligible to leave ratings?

### 1.9 Use the AI Chatbot
* **Goal:** Obtain answers regarding queue status or event details via conversational AI.
* **Preconditions:** AI assistant is enabled for the event.
* **Main flow:**
  1. Visitor submits a question (REQ-23).
  2. Chatbot queries backend for relevant event/queue data and responds.
* **Authorization Considerations:** AI must only access data the visitor is authorized to see.
* **Success Outcome:** Visitor receives accurate assistance.
* **Relevant Requirements:** REQ-23.
* **Constraint:** AI must never fabricate (hallucinate) live queue status, appointment availability, or transaction confirmations.

---

## 2. Staff / Administrator Journeys

### 2.1 Create and Configure a Queue
* **Goal:** Set up a new event, define its parameters, and open it to the public.
* **Preconditions:** Staff member is authenticated and has creation permissions.
* **Main flow:**
  1. Staff inputs event details (Title, Location, Category, Images) (REQ-13).
  2. Staff configures mode (Walk-in, Appointments, or both).
  3. Staff defines custom intake form fields.
* **Authorization Considerations:** The creator generally becomes the designated host with management permissions for this event.
* **Success Outcome:** Event is live and capable of generating tickets/appointments.
* **Relevant Requirements:** REQ-06, REQ-13.

### 2.2 Operate a Queue (Call Next)
* **Goal:** Manage the flow of a live sequential queue, calling visitors and marking outcomes.
* **Preconditions:** Event is live, staff is explicitly authorized for this specific event.
* **Main flow:**
  1. Staff selects "Call Next".
  2. System transitions the oldest waiting ticket to "Called".
  3. Staff delivers service and marks ticket as "Completed", "No-show", or "Skipped".
* **Alternate paths:**
  * *Ticket Cancellation (Recommended Default):* Require an explicit action by authorized staff to cancel affected tickets. Communicate the cancellation to affected visitors and preserve ticket history.
* **Failure & Recovery States:**
  * *Loss of connectivity / Conflicting state:* If a staff member loses connection or two staff members attempt to mutate the same ticket, the system must enforce strict state transitions and reject invalid operations. The UI must reconcile with the authoritative server state.
* **Authorization Considerations:** Strict enforcement that only authorized staff (via event-level permissions) can mutate ticket states. Sensitive visitor intake data must only be exposed to these authorized users.
* **Success Outcome:** The queue advances cleanly, preserving accurate data history.

### 2.3 Manage Appointment Schedules
* **Goal:** Oversee upcoming scheduled appointments.
* **Preconditions:** Event has active appointment slots configured.
* **Main flow:**
  1. Staff views the appointment calendar/list.
  2. Staff processes appointments as they occur.
* **Authorization Considerations:** Strict host permission checks on the server.
* **Success Outcome:** Staff has a clear view of scheduled capacity.
* **Relevant Requirements:** REQ-14.
* **Unresolved Decisions:** Can staff forcibly cancel or reschedule an attendee's appointment?

### 2.4 Review Queue Performance and Feedback
* **Goal:** Analyze event metrics and read customer ratings/comments.
* **Preconditions:** Event has generated completed tickets and feedback.
* **Main flow:**
  1. Staff views aggregated data.
  2. Staff reviews specific 1-5 star ratings and written feedback.
* **Success Outcome:** Host gains actionable insights into queue efficiency.
* **Relevant Requirements:** REQ-07.

### 2.5 Generate Business Reports (SAP Crystal Reports)
* **Goal:** Generate formatted business reports using SAP Crystal Reports.
* **Preconditions:** System has accumulated reportable data (activity, performance, appointments, feedback).
* **Main flow:**
  1. Staff requests a formatted business report.
  2. QueueFlow provides the necessary data and integration path to generate the SAP Crystal Report.
* **Authorization Considerations:** Staff must be authorized to access aggregated business data.
* **Success Outcome:** Standardized report generated for business intelligence.
* **Relevant Requirements:** REQ-20 (Crystal Reports).
* **Unresolved Decisions:** The exact implementation details and integration approach for generating the formatted SAP Crystal Reports remain open until the reporting architecture is fully designed. CSV/JSON export alone does not satisfy this requirement.

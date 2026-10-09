# QueueFlow Page Specifications

This document translates the approved page inventory and user journeys into clear, implementation-ready UI/UX specifications. It follows the core design system, branding, and information architecture principles established for QueueFlow.

**Role & Access Principles:**
* **Overlapping Relationships:** "Visitor" and "Organizer/Staff" are overlapping, event-scoped relationships, not mutually exclusive account types.
* **Unified Accounts:** A single authenticated account may hold tickets as a visitor and manage multiple events where it has the necessary permissions. The shared navigation experience must let eligible users reach both "My Tickets" and the "Staff Hub" without requiring separate accounts or a permanent role choice.
* **Event-Scoped Permissions:** Event creation permissions and management permissions must be checked separately and per event. Managing one event does not grant access to another.
* **Unresolved Decision:** The policy regarding whether organizers may join their own queues remains unresolved.

---

## 1. Public & Visitor Views

### 1.1 Discovery & Onboarding

#### 1.1.1 Landing / Home
**1. Page identity and purpose**
* **Name:** Landing / Home
* **Primary user and goal:** New and returning visitors discovering QueueFlow and finding services.
* **Related user journeys:** 1.1 Discover a Service/Event.
* **Applicable requirement IDs:** None directly.

**2. Content hierarchy**
* **Primary:** Value proposition ("A queue should not feel like waiting"), primary CTA (Find an Event / Search).
* **Secondary:** Featured or nearby active queues.
* **Tertiary:** Footer with support/about links, login for staff/returning users.

**3. Layout and components**
* **Structure:** Hero section with search bar, followed by a grid/list of featured/nearby events.
* **Components:** Primary Buttons (accent-primary), standard Cards (radius-card, bg-surface) for events.
* **Density:** Spacious, airy layout to communicate calm and efficiency.

**4. Interactions and behavior**
* **Search:** Entering text filters visible events or navigates to the Event Discovery view.
* **Event Selection:** Clicking an event card navigates to the Event Details View.

**5. UI states**
* **Normal:** Hero and populated event cards.
* **Loading:** Skeleton loaders for event cards.
* **Error:** Network error state displaying "Failed to load events" with a manual retry action.
* **Empty:** "No active events found."

**6. Responsive behavior**
* **Mobile:** Vertical scrolling. Hero content centered.
* **Desktop:** Event cards adjust to a multi-column grid.

**7. Accessibility and motion**
* **Focus:** Visible focus rings on search input and event cards. Focus lands on search input if navigated to explicitly.
* **Motion:** Fade in and slight upward drift (`translateY`) for page entrance. Must be disabled if `prefers-reduced-motion` is active.
* **Status:** Do not rely on color alone to indicate live queues; use text labels (e.g., "Live") and semantic icons.

**8. Data and trust considerations**
* **Data:** Publicly visible active events only.

**9. Acceptance criteria**
* Given the user visits the home page, the page renders without horizontal scrolling across all supported viewports.
* Given the user clicks a featured event card, the application routes to the corresponding Event Details view.
* Given a network failure during initial load, an error state with a retry button is displayed.

---

#### 1.1.2 Event Discovery / Map View
**1. Page identity and purpose**
* **Name:** Event Discovery / Map View
* **Primary user and goal:** Visitor finding a specific event by search, category, or geographic location.
* **Related user journeys:** 1.1 Discover a Service/Event.
* **Applicable requirement IDs:** REQ-10, REQ-08.

**2. Content hierarchy**
* **Primary:** Search input, Map view (REQ-10).
* **Secondary:** List of events (paginated - REQ-08), filter controls.
* **Tertiary:** Event metadata (distance, current status) on list items.

**3. Layout and components**
* **Structure:** Split view or toggleable view between List and Map.
* **Components:** Map container (`overflow-hidden`, radius-card), search inputs, filter dropdowns (bg-surface), event cards.

**4. Interactions and behavior**
* **Map:** Panning/zooming the map updates the visible events list.
* **Filtering:** Changing categories/status refines both map pins and list.
* **Pagination:** The list of events implements pagination (REQ-08) for performance.

**5. UI states**
* **Initial/Loading:** Skeleton list, loading spinner over map area.
* **Populated:** Map pins loaded, list populated.
* **Empty:** "No events found in this area."
* **Error:** Map or list fails to load due to network issues; clear error boundary with retry.
* **Location Denied:** Appears populated but without user-relative distance calculations.

**6. Responsive behavior**
* **Mobile:** Map and List are typically toggled via a floating action button or segmented control to maximize screen space. Map must not hijack vertical page scrolling unintentionally.
* **Desktop:** Side-by-side split view (Map on one side, scrolling List on the other).

**7. Accessibility and motion**
* **Map:** All map functionality must be usable and accessible through the equivalent list view. Map pins should be keyboard navigable where the API supports it.
* **Motion:** Smooth transition between map and list views on mobile, respecting reduced-motion preferences.
* **Labels:** Filtering inputs must have accessible labels.

**8. Data and trust considerations**
* **Data:** Requires user location permission for accurate distance, which must be requested contextually with a clear fallback if denied.

**9. Acceptance criteria**
* Given the user pans the map (REQ-10), the accompanying event list updates to reflect the new bounding box.
* Given a large number of results, the list displays them using pagination (REQ-08).
* Given location permissions are denied, the map still functions using a default regional center without exposing errors.

---

#### 1.1.3 Authentication / Registration View
**1. Page identity and purpose**
* **Name:** Authentication / Registration View
* **Primary user and goal:** User establishing a persistent identity.
* **Related user journeys:** 1.6 Register, Sign In, and Verify Identity.
* **Applicable requirement IDs:** REQ-04, REQ-05, REQ-11.

**2. Content hierarchy**
* **Primary:** Input fields for email/phone, OTP entry.
* **Secondary:** Username selection, submit actions.
* **Tertiary:** "Continue as Guest" fallback (if contextually appropriate).

**3. Layout and components**
* **Structure:** Centered card or modal/bottom sheet depending on entry point.
* **Components:** Inputs with persistent labels, OTP input group, Primary Button.

**4. Interactions and behavior**
* **Proposed Order:** The user provides an identifier (email/phone) -> verifies via OTP/link -> checks username availability -> establishes session. (This exact sequence remains an unresolved policy).
* **OTP:** Auto-advancing focus on OTP digit entry where supported.
* **Username:** Debounced real-time check for username availability (REQ-04).
* **Validation:** Immediate inline validation for email/phone format.

**5. UI states**
* **Normal:** Waiting for input.
* **Loading:** "Sending code...", "Verifying..." (button disabled, spinner).
* **Error States:** 
  * Expired code: "This code has expired. Please request a new one."
  * Invalid code: "Incorrect code."
  * Duplicate username: Username taken (inline red text, red border, error icon).
  * Network error: "Unable to reach the server. Please try again."
* **Success:** Brief success checkmark before redirect.

**6. Responsive behavior**
* **Mobile:** May appear as a Bottom Sheet if triggered contextually to preserve background context. Keyboards must not obscure inputs.
* **Desktop:** Centered Modal or standalone page card.

**7. Accessibility and motion**
* **Focus:** Strict focus trapping within the modal/sheet. Focus must return to the trigger element upon closing.
* **Validation Errors:** Errors must be announced to screen readers. Do not rely on a shaking animation; use text labels and clear icons.
* **Color:** Use semantic error icons alongside red text for errors.

**8. Data and trust considerations**
* **Data:** Secure transmission of credentials.
* **Unresolved Decision:** The exact OTP provider, authentication sequence, and the specific mechanism for securely transferring an existing guest ticket to a newly created authenticated account without duplication are unresolved product policies. Do not infer a linking mechanism.

**9. Acceptance criteria**
* Given an invalid or expired OTP, submitting displays an inline error message and does not crash or advance the flow (REQ-05).
* Given an entered username that already exists, the real-time verification (REQ-04) blocks submission and displays an error.
* Given a successful verification, a persistent authenticated session is established (REQ-11).

---

### 1.2 Event Interaction

#### 1.2.1 Event Details View
**1. Page identity and purpose**
* **Name:** Event Details View
* **Primary user and goal:** Visitor reviewing event information before joining a queue.
* **Related user journeys:** 1.1 Discover a Service/Event, 1.7 Participate in Comments.
* **Applicable requirement IDs:** REQ-02, REQ-03, REQ-08, REQ-09.

**2. Content hierarchy**
* **Primary:** Event Title, Live Queue Status (Total waiting, Estimated Wait), Primary CTA ("Join Queue" or "Book Appointment").
* **Secondary:** External Audio/Video (REQ-09), Host description, Location.
* **Tertiary:** Contextual Tabs (Announcements, Comments).

**3. Layout and components**
* **Structure:** Header with status and primary action, Media container, Tabbed content area below.
* **Components:** Tabs, Media Container (`overflow-hidden`), Comment list items, Like/Dislike tactile buttons.

**4. Interactions and behavior**
* **Join:** Clicking "Join" opens the Join Queue View.
* **Media:** External audio/video playback controls (REQ-09).
* **Comments:** Submitting a comment (REQ-02) appends it to the list. Toggling Like/Dislike (REQ-03) updates the counter.
* **Unresolved Decision:** Are Guest users permitted to comment or rate? If not, these interactions prompt authentication.

**5. UI states**
* **Normal:** Event data loaded.
* **Queue Full:** Primary CTA is disabled with clear text ("Queue is full").
* **Queue Closed to New Joins:** Primary CTA is disabled ("Closed to new joins"). Note: This queue-level state is distinct from whether existing tickets are being called.
* **Empty Tabs:** "No comments yet."
* **Stale Data:** Display indicator if live queue status loses connection.

**6. Responsive behavior**
* **Mobile:** Vertical stack. Tabs act as sticky headers when scrolling.
* **Desktop:** Horizontal layout possible (e.g., Video/Details on left, Comments/Queue status sticky on right).

**7. Accessibility and motion**
* **Video/Audio:** Must support keyboard controls and closed captions if provided by the external source.
* **Tabs:** Use standard ARIA tab roles (`role="tablist"`, `role="tab"`).

**8. Data and trust considerations**
* **Unresolved Decision:** The behavior and status display for existing tickets when a host exceptionally cancels an entire event remains unresolved.

**9. Acceptance criteria**
* Given a valid external media URL, the audio/video player successfully renders within the view (REQ-09).
* Given a queue that is marked "Closed to new joins" or "Paused", the "Join Queue" button is visibly disabled and explains why.
* Given a user submits a comment (REQ-02), it appears in the paginated (REQ-08) comment list upon successful backend confirmation.
* Given a user clicks Like or Dislike (REQ-03), the state immediately updates optimistically and handles server-side rejection gracefully.

---

#### 1.2.2 Join Queue / Book Appointment View
**1. Page identity and purpose**
* **Name:** Join Queue / Book Appointment View
* **Primary user and goal:** Visitor providing necessary info to secure a ticket or slot.
* **Related user journeys:** 1.2 Join a Walk-in Queue, 1.5 Book Scheduled Appointment.
* **Applicable requirement IDs:** REQ-06, REQ-14.

**2. Content hierarchy**
* **Primary:** Form fields configured by the host.
* **Secondary:** Datepicker (for appointments).
* **Tertiary:** Submission button, Terms/Privacy notice.

**3. Layout and components**
* **Structure:** Modal or Bottom Sheet over the Event Details view.
* **Components:** Custom Datepicker (REQ-14), Inputs (Text, Dropdowns - REQ-06), Primary Button.

**4. Interactions and behavior**
* **Form:** Multiple text boxes and dropdown lists (REQ-06) capture intake data.
* **Submission:** Validates required fields before backend submission. Concurrent join attempts or network timeouts trigger a reconciliation check with the authoritative state before retrying to prevent duplicate tickets.
* **Appointments:** Datepicker selection securely queries available slots before submission.
* **Unresolved Decisions:** The policies for visitor-initiated appointment cancellation, rescheduling, or early check-ins are unresolved.

**5. UI states**
* **Loading:** Submitting request (button disabled, spinner).
* **Error:** Validation errors (missing fields), "Queue is full", "Slot taken", Network error.
* **Success:** Transitions immediately to My Ticket View upon receiving the authoritative ticket.

**6. Responsive behavior**
* **Mobile:** Bottom Sheet. Keyboards must not obscure inputs.
* **Desktop:** Centered Modal.

**7. Accessibility and motion**
* **Keyboard:** Datepicker must be fully navigable via keyboard (arrow keys to move between dates). Focus trapped in modal.
* **Validation:** Form errors must be announced clearly to screen readers without relying solely on red borders.

**8. Data and trust considerations**
* **Privacy:** Intake form data is sensitive and must be explicitly noted as visible to staff.

**9. Acceptance criteria**
* Given a host configures custom text boxes and dropdowns (REQ-06), the form accurately renders and enforces required fields.
* Given an appointment flow, the datepicker (REQ-14) restricts selection to available, future dates.
* Given a successful submission, the UI does not allow a duplicate rapid resubmission and routes to the live status view.

---

### 1.3 Active Tickets & Post-Service

#### 1.3.1 My Tickets List
**1. Page identity and purpose**
* **Name:** My Tickets List
* **Primary user and goal:** Visitor locating their active and past tickets.
* **Related user journeys:** 1.3 Track Queue Status.
* **Applicable requirement IDs:** REQ-08.

**2. Content hierarchy**
* **Primary:** Active/Upcoming tickets (cards).
* **Secondary:** Past/Historical tickets (paginated list - REQ-08).

**3. Layout and components**
* **Structure:** Segmented control or distinct sections for Active vs. History.
* **Components:** Ticket Cards displaying primary status pill and token number.

**4. Interactions and behavior**
* Clicking an Active ticket opens the My Ticket / Live Queue Status view.

**5. UI states**
* **Loading:** Skeleton cards during data fetch.
* **Empty:** "You don't have any active tickets."
* **Error:** Network error state for fetching ticket history.

**6. Responsive behavior**
* Native vertical list scaling.

**7. Accessibility and motion**
* Standard focus states for cards.

**8. Data and trust considerations**
* **Unresolved Decision:** The mechanism for a Guest to securely recover an active ticket if they close their browser session without registering is unresolved.

**9. Acceptance criteria**
* Given the user has active tickets, they are visually prioritized and clearly distinct from historical tickets.
* Given a large ticket history, the list loads sequentially using pagination (REQ-08).

---

#### 1.3.2 My Ticket / Live Queue Status
**1. Page identity and purpose**
* **Name:** My Ticket / Live Queue Status
* **Primary user and goal:** Visitor monitoring their real-time status and wait time.
* **Related user journeys:** 1.3 Track Queue Status.
* **Applicable requirement IDs:** REQ-12.

**2. Content hierarchy**
* **Primary:** Ticket Token (e.g., #A-12), Current Status (Waiting, Called), Estimated Wait Time (REQ-12).
* **Secondary:** Position in line, Queue-level state (Paused, Closed).
* **Tertiary:** Action to Cancel Ticket.

**3. Layout and components**
* **Structure:** Highly focused, minimal distraction view. Large typography.
* **Components:** Tabular numerals for changing numbers, Status Pills, Secondary Button (Cancel).

**4. Interactions and behavior**
* **Realtime Updates:** Position and estimated wait time update automatically.
* **Cancellation:** Cancelling a ticket requires a destructive-action confirmation dialog.
* **Unresolved Decisions:** The policies for individual ticket cancellation rules, grace periods for missed calls, and the behavior of an existing ticket when the entire event is exceptionally cancelled by a host.

**5. UI states**
* **Waiting:** Normal state, cyan/amber indicators.
* **Called:** High emphasis state, distinct background change, clear instructions to approach staff.
* **Queue Paused:** Ticket remains active, but a persistent banner indicates the queue is paused and calling is suspended.
* **Queue Closed to New Joins:** Ticket remains active and progressing. (Do not imply that closing to *new* joins halts *existing* tickets).
* **Stale/Offline:** Grayed out indicators with "Reconnecting..." message. Values are marked as potentially outdated.
* **ML Unavailable:** Wait time falls back to a clear unavailable-estimate state (e.g., "Estimating..." or hidden) if ML prediction (REQ-12) fails or is unavailable, without promising a standard average unless one is established by the project architecture.

**6. Responsive behavior**
* Must remain perfectly readable on the smallest supported mobile devices without truncating the token or primary status.

**7. Accessibility and motion**
* **Motion:** Number advancements use an upward slide transition unless reduced-motion is requested. Realtime updates must be interruptible.
* **Accessibility:** Status changes (e.g., from Waiting to Called) must be announced to screen readers via ARIA live regions. Do not rely solely on color to indicate the "Called" state.

**8. Data and trust considerations**
* **AI Predictions vs Authoritative Data:** The on-device ML wait-time estimate (REQ-12) must be clearly labeled as an "Estimate", distinct from the authoritative system data like token number and current status.
* **Source of Truth:** This interface is the definitive source of truth; do not rely on push notifications as a guarantee.

**9. Acceptance criteria**
* Given an active connection, the ticket's position updates in real-time to reflect the backend queue order.
* Given ML predictions are available, they are clearly labeled as estimates (REQ-12) and do not overwrite authoritative ticket states.
* Given the queue is paused, a warning banner appears, but the ticket retains its position.
* Given a loss of connectivity, the UI visibly indicates the data is stale rather than presenting it as live.

---

#### 1.3.3 Service Rating / Feedback Modal
**1. Page identity and purpose**
* **Name:** Service Rating / Feedback Modal
* **Primary user and goal:** Visitor providing feedback upon service completion.
* **Related user journeys:** 1.8 Submit Event Ratings.
* **Applicable requirement IDs:** REQ-07.

**2. Content hierarchy**
* **Primary:** 1-5 Star interactive rating (REQ-07).
* **Secondary:** Optional text feedback area.
* **Tertiary:** Submit / Skip actions.

**3. Layout and components**
* **Structure:** Modal or Sheet appearing after a ticket transitions to "Completed".
* **Components:** Interactive Star Row, Textarea, Primary Button.

**4. Interactions and behavior**
* **Rating:** Tapping a star selects it and updates visual state.
* **Unresolved Decision:** Are Guest users eligible to leave ratings?

**5. UI states**
* **Loading:** Submitting feedback (spinner).
* **Error:** Network error on submission.
* **Success:** Brief "Thank you" state before closing.

**6. Responsive behavior**
* Standard Modal/Sheet adaptation.

**7. Accessibility and motion**
* **Keyboard:** Star rating must be keyboard navigable (arrow keys) and usable with screen readers via `aria-valuenow`.
* **Motion:** Slight scale effect on star selection, respecting reduced-motion.

**8. Data and trust considerations**
* Users can only rate a service once per completed ticket.

**9. Acceptance criteria**
* Given a completed ticket, the interface successfully captures an interactive 1-5 star rating and optional text (REQ-07).
* Given the user skips the rating, the modal closes without submitting blank data.

---

## 2. Staff & Administrator Views

### 2.1 Global Staff Dashboard

#### 2.1.1 Staff Hub
**1. Page identity and purpose**
* **Name:** Staff Hub
* **Primary user and goal:** Authenticated staff member accessing their managed events.
* **Related user journeys:** 2.1 Create and Configure a Queue.
* **Applicable requirement IDs:** None directly.

**2. Content hierarchy**
* **Primary:** List of managed events with quick-status indicators (Live, Draft, Closed).
* **Secondary:** CTA to "Create New Event".

**3. Layout and components**
* **Structure:** Grid or list of management cards.
* **Components:** Event Management Cards, Primary Button for creation.

**4. Interactions and behavior**
* Clicking an event opens the Live Queue Dashboard (Staff).

**5. UI states**
* **Loading:** Fetching permissions and event lists.
* **Empty:** "You aren't managing any events yet." -> Primary action points to Create.
* **Unauthorized:** "You do not have permission to view staff dashboards."

**6. Responsive behavior**
* Scales from single column on mobile to multi-column grid on desktop.

**7. Accessibility and motion**
* Standard card focus states. Labels indicating event status (not just color).

**8. Data and trust considerations**
* Only displays events where the user holds explicit management permissions based on server-side checks.

**9. Acceptance criteria**
* Given an authenticated user with staff permissions, the hub displays only the events they are authorized to manage.
* Given a user without staff permissions accesses the route, they are gracefully blocked and redirected.

---

### 2.2 Event Management

#### 2.2.1 Event Creator / Editor
**1. Page identity and purpose**
* **Name:** Event Creator / Editor
* **Primary user and goal:** Staff defining event details and intake forms.
* **Related user journeys:** 2.1 Create and Configure a Queue.
* **Applicable requirement IDs:** REQ-06, REQ-13.

**2. Content hierarchy**
* **Primary:** Core details (Title, Location, Queue Mode).
* **Secondary:** Image/File Upload zone (REQ-13).
* **Tertiary:** Custom Form Builder (Text boxes, Dropdowns - REQ-06).

**3. Layout and components**
* **Structure:** Multi-step wizard or long-scrolling form with distinct sections.
* **Components:** Media Upload Container (dashed border), Input fields, Dynamic list builder for custom form fields.

**4. Interactions and behavior**
* **Uploads:** Drag-and-drop or tap to select image files (REQ-13).
* **Form Builder:** Add, remove, or reorder custom intake questions.

**5. UI states**
* **Validation:** Inline errors for missing required configuration fields.
* **Uploading:** Progress indicator for file uploads.
* **Error:** Upload failed due to size limit or network error.

**6. Responsive behavior**
* **Mobile:** Vertical form.
* **Desktop:** May use a sidebar navigation to jump between sections (Details, Forms, Settings).

**7. Accessibility and motion**
* Drag-and-drop upload must have an accessible keyboard/click alternative. Form builder controls (Add/Remove) must be keyboard navigable.

**8. Data and trust considerations**
* Files uploaded must adhere to strict size and type limits before reaching cloud storage.

**9. Acceptance criteria**
* Given a valid file, the user can successfully upload image assets (REQ-13).
* Given the form builder, the user can configure multiple custom text boxes and dropdown lists for the intake form (REQ-06) and save them to the event configuration.

---

### 2.3 Active Queue Operation

#### 2.3.1 Live Queue Dashboard (Staff)
**1. Page identity and purpose**
* **Name:** Live Queue Dashboard
* **Primary user and goal:** Staff actively managing the flow of the walk-in queue.
* **Related user journeys:** 2.2 Operate a Queue.
* **Applicable requirement IDs:** REQ-08.

**2. Content hierarchy**
* **Primary:** Active "Called" visitor details, "Call Next" dominant CTA.
* **Secondary:** List of waiting visitors, Queue-level controls (Pause, Close).
* **Tertiary:** Recently completed/skipped tickets (Ticket history).

**3. Layout and components**
* **Structure:** Dashboard view. On desktop, often split (Current Call on left, Waiting List on right).
* **Components:** Large Primary Button ("Call Next"), List/Table for waiting users, Badges for queue state.

**4. Interactions and behavior**
* **Call Next:** Transitions the oldest waiting ticket to "Called".
* **Resolve:** Mark currently called ticket as Completed, No-Show, or Skipped.
* **Queue Control:** Toggle Pause or Close to new joins. (Pause preserves queue but stops calling; Close stops joins but allows calling). Keep these states distinctly labeled.
* **Ticket Cancellation:** Explicit destructive action to cancel a specific waiting ticket.
* **Unresolved Decision:** The systemic behavior of existing tickets if the queue or event is exceptionally cancelled by a host.

**5. UI states**
* **Empty Queue:** "Call Next" is disabled. "Queue is empty."
* **Conflict State:** If another staff member calls a ticket simultaneously, the UI must gracefully reject the duplicate operation, reconcile with the authoritative server state, and display the updated queue without crashing.
* **Offline:** Disables mutation controls until reconnected.

**6. Responsive behavior**
* **Mobile:** "Call Next" action must remain highly accessible (e.g., sticky at bottom). Lists are stacked. Staff controls must be spaced to prevent accidental "Call Next" or "Cancel" actions on touch screens. They must not obscure vital ticket intake data.
* **Desktop:** Maximizes horizontal space to show current ticket details alongside the upcoming list.

**7. Accessibility and motion**
* **Feedback:** Visual feedback and ARIA live region announcements when a ticket is successfully called or completed.

**8. Data and trust considerations**
* Strict authorization checks required for all mutations.
* Intake data (phone numbers, names) exposed here is sensitive and must be protected.

**9. Acceptance criteria**
* Given authorized access, staff can trigger a state transition to call the next visitor and subsequently resolve their ticket.
* Given an attempt by two staff members to call the same ticket, the system rejects one and reconciles the dashboard state.
* Given a large ticket history, the historical list supports pagination (REQ-08).

---

#### 2.3.2 Appointment Manager
**1. Page identity and purpose**
* **Name:** Appointment Manager
* **Primary user and goal:** Staff viewing and checking in scheduled appointments.
* **Related user journeys:** 2.3 Manage Appointment Schedules.
* **Applicable requirement IDs:** REQ-14.

**2. Content hierarchy**
* **Primary:** Date selector (REQ-14) / Calendar view.
* **Secondary:** List of appointments for the selected date.
* **Tertiary:** Check-in / Cancel actions per appointment.

**3. Layout and components**
* **Structure:** Calendar or Date-based list view.
* **Components:** Custom Datepicker (REQ-14) used for navigation, List items.

**4. Interactions and behavior**
* Selecting a date loads the schedule for that day.
* **Unresolved Decision:** Can staff forcibly cancel or reschedule? Can appointments be converted to live walk-ins?

**5. UI states**
* **Loading:** Fetching schedule for date.
* **Empty Date:** "No appointments scheduled for this date."
* **Conflict:** Trying to check in an already checked-in appointment safely reconciles.

**6. Responsive behavior**
* **Mobile:** Date carousel or list.
* **Desktop:** Full calendar view or dense list table.

**7. Accessibility and motion**
* Calendar navigation must be keyboard accessible and adequately labeled.

**8. Data and trust considerations**
* Ensure sensitive appointment details are only visible to authorized staff.

**9. Acceptance criteria**
* Given a selection on the datepicker (REQ-14), the view accurately filters and displays scheduled slots for that day.

---

### 2.4 Analytics & Reporting

#### 2.4.1 Event Performance & Feedback View
**1. Page identity and purpose**
* **Name:** Event Performance & Feedback View
* **Primary user and goal:** Staff reviewing queue metrics and visitor ratings.
* **Related user journeys:** 2.4 Review Queue Performance.
* **Applicable requirement IDs:** REQ-07, REQ-08.

**2. Content hierarchy**
* **Primary:** Aggregate metrics (Average Wait, Total Served, Average Rating).
* **Secondary:** Paginated list of written feedback and 1-5 star ratings (REQ-07, REQ-08).

**3. Layout and components**
* **Structure:** Dashboard with metric cards and a data list below.
* **Components:** Summary Cards, List Items showing star components.

**4. Interactions and behavior**
* Sorting/Filtering feedback (e.g., "Show only 1-star reviews").

**5. UI states**
* **Loading:** Skeletons for metric cards.
* **Empty:** "No feedback received yet."

**6. Responsive behavior**
* Metrics stack vertically on mobile, horizontally on desktop.

**7. Accessibility and motion**
* Data visualizations (if any) must have accessible text alternatives. Average ratings should read out as numbers, not just visual stars.

**8. Data and trust considerations**
* Feedback data is for staff eyes only unless explicitly published.

**9. Acceptance criteria**
* Given completed tickets with ratings, the view accurately displays aggregated interactive rating data (REQ-07).
* Given a large number of feedback entries, the list supports pagination (REQ-08).

---

#### 2.4.2 Business Reports Export View
**1. Page identity and purpose**
* **Name:** Business Reports Export View
* **Primary user and goal:** Staff triggering formatted business report generation.
* **Related user journeys:** 2.5 Generate Business Reports.
* **Applicable requirement IDs:** REQ-20.

**2. Content hierarchy**
* **Primary:** Date range selectors, Report type dropdown.
* **Secondary:** "Request Report Generation" CTA.

**3. Layout and components**
* **Structure:** Simple configuration form.

**4. Interactions and behavior**
* User selects parameters and triggers the report generation process.
* **Unresolved Decision:** The exact integration method, report generation mechanism on the backend, supported report formats, and the ultimate delivery workflow for SAP Crystal Reports (REQ-20) are unresolved. A generic CSV/JSON export does not satisfy this requirement.

**5. UI states**
* **Loading:** "Requesting report..." (may take time, requires clear non-blocking feedback).
* **Success/Pending:** "Report generation requested. You will be notified when it is ready."
* **Error:** Configuration or backend generation failure.

**6. Responsive behavior**
* Standard form scaling.

**7. Accessibility and motion**
* Clear status announcements when a report request is initiated or completes.

**8. Data and trust considerations**
* High-level business data export requires appropriate authorization.

**9. Acceptance criteria**
* Given authorized staff input, the interface successfully packages the requested parameters and sends them to the backend to initiate the Crystal Reports generation process (REQ-20).

---

## 3. Shared Interfaces & Overlays

### 3.1 AI Chatbot (Visitor)
**1. Page identity and purpose**
* **Name:** AI Chatbot
* **Primary user and goal:** Visitor asking questions about the event or their queue status.
* **Related user journeys:** 1.9 Use the AI Chatbot.
* **Applicable requirement IDs:** REQ-23.

**2. Content hierarchy**
* **Primary:** Conversational message history.
* **Secondary:** Input field and send button.

**3. Layout and components**
* **Structure:** Floating panel, drawer, or dedicated tab.
* **Components:** Message bubbles (distinguishing user vs AI), text input.

**4. Interactions and behavior**
* User types a query, AI responds.
* **Unresolved Decision:** Exact UI placement (Floating button vs Tab).

**5. UI states**
* **Loading:** Typing indicator (three dots).
* **Error:** "I'm having trouble connecting right now."
* **Empty:** Welcoming prompt.

**6. Responsive behavior**
* **Mobile:** Opens as a full-screen or large bottom sheet overlay.
* **Desktop:** Floating panel docked to the side.

**7. Accessibility and motion**
* New messages must be announced to screen readers.
* Streaming text should avoid DOM thrashing animations.

**8. Data and trust considerations**
* **Constraint:** Must not hallucinate live queue status or transaction confirmations. Predictions must be clearly labeled as estimates.
* **Authorization:** AI must only access context authorized for the current user/guest.

**9. Acceptance criteria**
* Given a user prompt, the interface supports generative AI conversational capabilities (REQ-23).
* Given an AI response regarding wait times, the text is clearly differentiated from authoritative system data.

### 3.2 Global Notifications/Alerts
**1. Page identity and purpose**
* **Name:** Global Notifications/Alerts
* **Primary user and goal:** All users receiving transient feedback or critical alerts.
* **Applicable requirement IDs:** None directly.

**2. Layout and components**
* **Components:** Toasts (transient feedback like "Saved") and persistent Alert Banners (critical info like "Queue Paused").

**3. Interactions and behavior**
* Toasts auto-dismiss. Banners may require explicit dismissal or persist based on backend state.

**4. Accessibility and motion**
* Must use appropriate ARIA roles (e.g., `role="alert"` or `role="status"`).
* Slide in/out gracefully, respecting reduced-motion.

**9. Acceptance criteria**
* Given a successful background action (e.g., save), a non-blocking toast appears and auto-dismisses.
* Given a critical queue state change, a persistent alert banner appears and announces itself to screen readers.

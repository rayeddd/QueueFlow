# QueueFlow Page Inventory and Navigation Architecture

This document establishes the proposed page and screen inventory for QueueFlow, detailing the navigation architecture and mapping user journeys to specific views. It does not dictate exact component placement, URL paths, or final detailed screen layouts.

## 1. Navigation Architecture (Proposed)

QueueFlow's navigation separates the Visitor experience from the Staff/Administrator experience.

* **Primary Navigation:** Determines the user's overarching context (e.g., "Find Events" vs. "My Tickets" vs. "Staff Hub"). The structural container (e.g., bottom navigation on mobile, sidebars on desktop) remains a proposed option pending exact page specifications.
* **Contextual Navigation:** Exists within a specific event or queue (e.g., switching between "Event Details" and "Comments"). This typically relies on tabs, segmented controls, or progressive disclosure (modals/sheets) to keep the user focused.
* **Shared Experiences / Global Elements:**
  * **Authentication & Guest Access Prompts:** Accessible globally (often via modals or sheets) to securely restore a guest session, or to seamlessly convert Guests to Authenticated users without losing their current ticket or context.
  * **Global Notifications/Alerts:** In-app alerts for critical queue status changes.
  * **AI Chatbot (Visitor):** A contextual or floating interface to assist users without requiring them to navigate away from their active ticket (REQ-23).

## 2. Page & Screen Inventory

### 2.1 Public & Visitor Views
These views support both Guest and Authenticated states. Staff/Administrator is a separate role, while Guest/Authenticated is simply an account state.

**A. Discovery & Onboarding**
* **Landing / Home (Proposed):** Introduction to QueueFlow and the primary search/discovery entry point.
* **Event Discovery / Map View:** Browse, search, and filter public events. Incorporates map-based discovery (REQ-10) and pagination for event history/lists (REQ-08).
* **Authentication / Registration View:** Shared flow for login, email/phone verification (REQ-05), and real-time username selection (REQ-04). Supports guest-to-account conversion without inventing unapproved recovery mechanisms.

**B. Event Interaction**
* **Event Details View:** The hub for a specific event. Displays queue size, wait times, external audio/video playback (REQ-09), and host information.
  * *Contextual Tabs/Panels:* Announcements, real-time Comments (REQ-02, REQ-08), and Reactions (REQ-03).
* **Join Queue / Book Appointment View:** The configurable intake form (REQ-06). Handled via a modal, sheet, or dedicated contextual step. Includes the datepicker for appointments (REQ-14).

**C. Active Tickets & Post-Service**
* **My Tickets List (Proposed):** A view allowing visitors to find and access their active tickets, while cleanly distinguishing them from their ticket history (REQ-08).
* **My Ticket / Live Queue Status:** The critical visitor view and primary source of truth. 
  * Displays ML wait-time estimates (REQ-12).
  * Explicitly distinguishes **queue-level states** (e.g., paused, closed to new joins) from **ticket-level lifecycle states** (waiting, called, completed, no-show/skipped, or explicitly cancelled).
  * Does not invent the behavior of existing tickets when a queue or event is exceptionally cancelled (this remains an unresolved policy).
  * Will support the unresolved policies around appointment cancellations, rescheduling, and check-ins once decided.
* **Service Rating / Feedback Modal:** Prompted upon ticket completion to capture 1-5 star interactive ratings and text feedback (REQ-07).

### 2.2 Staff & Administrator Views
These views are strictly protected and require specific event-level permissions. Staff access does not imply global unrestricted administrator rights.

**A. Global Staff Dashboard**
* **Staff Hub:** Lists all events where the user holds management permissions. The entry point for event creation and queue operation.

**B. Event Management**
* **Event Creator / Editor:** Form to configure event details, image/file uploads (REQ-13), categories, queue modes, and multiple text boxes / dropdown lists for intake forms (REQ-06).

**C. Active Queue Operation**
* **Live Queue Dashboard (Staff):** The primary operational interface.
  * *Features:* "Call Next", active ticket list (with pagination for large ticket histories, REQ-08), and manual ticket-level status overrides (No-show, Skipped, Cancel individual ticket).
  * *Queue-Level Controls:* Explicit controls for queue capacity (Pause, Close to new joins). Event/queue exceptional cancellation behaviors remain unresolved policies.
* **Appointment Manager:** Calendar or list view of scheduled appointments (REQ-14) to manage check-ins and capacity.

**D. Analytics & Reporting**
* **Event Performance & Feedback View:** Aggregated metrics, average service times, and paginated review of visitor ratings (REQ-07, REQ-08).
* **Business Reports Export View:** Interface to request SAP Crystal Reports generation (REQ-20).

## 3. Requirement Traceability Mapping

This table maps all 23 confirmed requirements using their exact names from the project requirements document to their primary architectural domains. Not every requirement corresponds to a UI page; some are cross-cutting implementation or documentation concerns.

The **Status** column describes the **maturity of the proposed UI mapping**, not implementation completion:
* **Confirmed mapping:** The proposed placement is strongly supported by the current requirements and user journeys.
* **Proposed mapping:** A reasonable placement, but it still needs explicit approval.
* **Unresolved placement:** The appropriate page or interaction is not yet determined.
* **No dedicated UI screen:** The requirement is primarily documentation, infrastructure, or implementation work.

| Requirement | Primary Concern | Placement / UI Dependency | Status |
| :--- | :--- | :--- | :--- |
| **REQ-01 — ERD** | Documentation | N/A | No dedicated UI screen |
| **REQ-02 — Real-Time Comments** | UI / Database | Event Details (Tab/Panel) | Confirmed mapping |
| **REQ-03 — Like/Dislike** | UI / Database | Event Details (Tab/Panel) | Confirmed mapping |
| **REQ-04 — Real-Time Username Verification** | UI / Backend | Authentication / Registration View | Confirmed mapping |
| **REQ-05 — Email and Phone Verification** | UI / Auth | Authentication / Registration View | Confirmed mapping |
| **REQ-06 — Multiple Text Boxes and Dropdown Lists** | UI | Join Form (Visitor) / Event Creator (Staff) | Confirmed mapping |
| **REQ-07 — Interactive Rating** | UI / Database | Service Rating (Visitor) / Performance View | Confirmed mapping |
| **REQ-08 — Pagination** | Cross-cutting UI | Event history, Ticket history, Comments | Confirmed mapping |
| **REQ-09 — External Audio/Video Playback** | UI | Event Details View | Confirmed mapping |
| **REQ-10 — Google Maps** | UI | Event Discovery / Map View | Confirmed mapping |
| **REQ-11 — Authentication Session** | Cross-cutting Backend | Authentication View / Global State | Confirmed mapping |
| **REQ-12 — On-Device Machine Learning** | UI / ML | My Ticket / Live Queue Status | Confirmed mapping |
| **REQ-13 — Image/File Upload and Cloud Storage** | UI / Storage | Event Creator / Editor (Staff) | Confirmed mapping |
| **REQ-14 — Datepicker** | UI | Join Form (Visitor) / Appt Manager (Staff) | Confirmed mapping |
| **REQ-15 — Animations** | Cross-cutting UI | Framer Motion (Global) | No dedicated UI screen |
| **REQ-16 — CSS Framework** | Cross-cutting UI | Tailwind CSS (Global) | No dedicated UI screen |
| **REQ-17 — Modern Development Workflow** | Implementation | N/A (Git/GitHub) | No dedicated UI screen |
| **REQ-18 — GraphQL or Modern API Layer** | Implementation | N/A (tRPC) | No dedicated UI screen |
| **REQ-19 — RESTful API** | Implementation | N/A (Route Handlers) | No dedicated UI screen |
| **REQ-20 — Crystal Reports** | UI / Backend | Business Reports Export View | Proposed mapping |
| **REQ-21 — Modern Frontend Framework** | Implementation | N/A (React/Next.js) | No dedicated UI screen |
| **REQ-22 — Containerization and Deployment Pipeline** | Implementation | N/A (Docker/GitHub Actions) | No dedicated UI screen |
| **REQ-23 — Generative AI** | UI / AI | Shared Contextual Interface | Proposed mapping |

## 4. Responsive & Structural Differences
As defined in `RESPONSIVE.md`, exact layout structures adapt by device. We do not lock in exact patterns here, but note the structural principles:
* **Mobile:** Heavy reliance on vertical stacking and progressive disclosure. Shared experiences like Authentication or the Join Form will likely utilize Bottom Sheets or Modals to preserve context.
* **Desktop:** Horizontal space allows parallel views (e.g., Event Details side-by-side with Live Comments, or a persistent AI Chatbot pane as a proposed option).

## 5. Open Decisions & Unresolved Architecture
* **AI Chatbot Placement:** Should the AI Chatbot (REQ-23) be a globally accessible floating action button, a dedicated tab, or embedded directly within the Event Details?
* **Guest Access to Social Features:** If future policy decides Guests cannot comment or rate, the Event Details and Post-Service views must gracefully lock or hide these features behind an authentication prompt.
* **Guest Ticket Recovery:** The exact secure mechanism for a Guest to return to an active ticket if they close their browser is unresolved. (No unapproved mechanisms will be invented here).
* **Appointment Lifecycle:** Behaviors for appointment cancellation, rescheduling, check-in, and missed appointments remain unresolved policies.
* **Crystal Reports (REQ-20):** A "Business Reports Export View" is a proposed mapping for UI placement. However, the exact user flow, report parameters, workflow, and SAP integration architecture remain strictly unresolved.
* **Queue / Event Cancellation Policies:** The behavior of existing tickets when a host cancels a queue or an entire event remains an explicitly unresolved policy rather than silently inferred.
* **Primary Navigation Container:** The exact structural container (e.g., Bottom Nav Bar vs. Hamburger Menu on mobile) remains a proposed recommendation until exact page specifications are drawn.

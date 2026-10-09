# QueueFlow Component Language

This document defines the reusable component patterns for QueueFlow. These components are designed to be implemented using Tailwind CSS and Framer Motion.

## Navigation Primitives

* **Visual Role:** Clear, accessible wayfinding without cluttering the primary view.
* **Desktop Navigation:** Use consistent sidebar or top-level navigation patterns to leverage horizontal space.
* **Mobile Navigation:** Utilize bottom navigation or hamburger/drawer patterns. Primary actions should remain within comfortable thumb reach.
* **Active/Inactive States:** Clearly distinguish the active route (e.g., using a high-contrast accent or surface elevation) from inactive routes (e.g., using muted text tokens).
* **Back & Contextual Navigation:** Provide clear "Back" affordances when digging into detailed views. Contextual navigation (like tabs within an event) should sit logically above the content it controls.
* **Breadcrumbs:** Use breadcrumbs where appropriate for deep hierarchies to establish clear location context.
* **Accessibility:** All navigation items must have clear focus states (`focus:ring`) and provide minimum 44x44px touch targets.
* **Responsive Adaptation:** Navigation must seamlessly collapse or expand across breakpoints without losing context.
* **Motion Behavior:** Navigation transitions (e.g., opening a drawer or switching tabs) should feel smooth and directional, respecting the "Motion is progress" philosophy.

## Interactive Controls

### Buttons
* **Primary Button:** Primary actions should use the QueueFlow accent treatment with a foreground color that provides sufficient WCAG contrast. The exact foreground color should come from the design tokens. Buttons use the appropriate interactive radius token. Used for primary progression (Join, Next, Save).
* **Secondary Button:** Surface-elevated background (`bg-surface-elevated`), cyan text. Used for secondary actions (Edit, Cancel).
* **Ghost/Tertiary Button:** Transparent background, `text-secondary`. Hover state turns text white.
* **Tactile Buttons (Like/Dislike):** Small hit areas that trigger a Framer Motion `whileTap={{ scale: 0.95 }}` effect for physical feedback.
* **Accessibility:** All buttons must have a `focus:ring` state. Minimum touch target 44x44px.

### Inputs & Forms (Text, Textareas, Select, OTP)
* **Visual Role:** Clean, highly accessible entry fields.
* **Styling:** `bg-surface`, 1px border (`border-white/10`). 
* **Focus State:** 1px solid cyan border/ring.
* **Labels:** Must use persistent, visible labels above the input (no placeholder-only labels).
* **OTP Inputs:** Series of individual, centered text boxes that auto-advance focus on typing.
* **Validation Feedback:** Inline error text (`text-status-error`) appearing below the input, accompanied by a Lucide error icon. Red border on the input itself.

## Data Display & Status

### Cards
* **Visual Role:** Self-contained units of information (Event, Ticket, Profile).
* **Styling:** `bg-surface`, `p-4` or `p-6`. Cards use the appropriate surface radius token.
* **Hover:** For clickable cards, a slight translation `translate-y-[-2px]` and background shift to `bg-surface-elevated`.

### Status Pills & Queue Position Indicators
* **Visual Role:** Immediate status recognition.
* **Styling:** Highly rounded (`rounded-full`), small text (`text-xs` or `text-sm`), padded.
* **Colors:** Semantic mapping (e.g., Emerald for "Completed", Amber for "Waiting", Cyan for "Next").
* **Queue Position:** Large, highly legible typography using tabular numerals for rapidly changing numbers.

### Tables / Lists
* Prefer card-based lists or unified list groups over rigid, borders-heavy tables, especially for responsive scaling.

## Feedback & Overlays

### Toasts & Alerts
* **Role:** Transient, non-blocking feedback (Success, Error).
* **Styling:** Floating glassmorphic pill at the top or bottom of the screen. Slides in, pauses, slides out.
* **Content:** Lucide Icon + short, direct text.

### Dialogs, Sheets, & Drawers
* **Role:** Contextual workflows without leaving the current context.
* **Styling:** `bg-surface` or glassmorphic. Must have a dark, semi-transparent backdrop (`bg-app/80 backdrop-blur-sm`).
* **Responsive:** Use centered Modals for Desktop. Use Bottom Sheets for Mobile/Capacitor. Bottom sheets use the appropriate sheet radius token.

### Skeletons & States
* **Skeleton Loaders:** QueueFlow skeletons should use subtle motion consistent with the visual language. A recessed track with a restrained sweeping highlight may be used where appropriate and where performance permits. The system must allow simpler static or low-cost skeletons when necessary.
* **Empty/Error States:** Centered content, muted icon, clear heading, and a primary action button to escape or retry.

## Media & Integration

### Media Containers (Maps, YouTube, Uploads)
* **Visual Role:** Unified bounding boxes for third-party or user content.
* **Styling:** `overflow-hidden`. Media containers use the appropriate surface radius token.
* **Maps:** Maps should visually integrate with QueueFlow's dark visual system while maintaining readability, contrast, and usability. Leave the actual Google Maps styling implementation for the implementation phase.
* **Upload Areas:** Dashed border (`border-dashed border-white/20`), `bg-surface`. Active drag state highlights the border cyan.

### Datepickers
* Customized React Datepicker. 
* Uses standard card styling (`bg-surface`), cyan highlights for selected dates, and muted text/disabled pointers for unavailable dates.

## AI & Advanced Interactions

### AI Prediction Displays
* **Visual Role:** AI-derived information should be clearly distinguishable from verified system data through clear labeling and context. Use terms such as “Estimated”, “Predicted”, or “AI-generated” where appropriate. No dedicated AI visual branding is required at this stage.

### AI Chatbot Primitives
* **Visual Role:** Conversational interface.
* **Components:** Ensure clear message attribution and a readable conversational hierarchy. Design must distinctively separate user versus assistant messages with accessible contrast. Support real-time typing/generation states, full markdown/content rendering, and responsive behavior for both mobile and desktop. Exact visual treatments will be defined during the specific chatbot UX design phase.

### Comments & Ratings
* **Rating:** 5-star interactive row. Unselected stars are `text-secondary`, selected are `text-status-warning` (Amber) or Cyan.
* **Comments:** Streamlined list items. Must handle real-time appending gracefully.

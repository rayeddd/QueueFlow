# QueueFlow Design System

This document defines the foundational design tokens and rules for QueueFlow's UI, intended for implementation with Tailwind CSS.

## Color System

QueueFlow uses a semantic color system. Components should generally consume semantic roles rather than directly depending on raw hex values. This makes the design system easier to maintain and scalable.

### Base Color Tokens
* `bg-app`: `#0B0A1A` (Deepest indigo)
* `bg-surface`: `#131127` (Card/surface indigo)
* `bg-surface-elevated`: `#1A1835` (Hover/elevated indigo)
* `accent-primary`: `#06B6D4` (Actionable cyan)
* `accent-hover`: `#0891B2` (Darker cyan)
* `accent-glow`: `rgba(6, 182, 212, 0.3)`
* `accent-muted`: `rgba(6, 182, 212, 0.1)`
* `text-cyan`: `#22D3EE` (Lighter cyan for text)

### Semantic Color Roles

**Surfaces**
* **App:** Main background (`bg-app`).
* **Surface:** Standard cards and containers (`bg-surface`).
* **Elevated:** Hover states, elevated cards, dropdowns (`bg-surface-elevated`).
* **Overlay:** Dark backdrops for modals/sheets (`bg-app/80`).

**Text**
* **Primary:** High emphasis (e.g., `#FFFFFF`).
* **Secondary:** Medium emphasis (e.g., `#94A3B8`).
* **Tertiary:** Low emphasis (e.g., `#64748B`).
* **Interactive:** Actionable text (e.g., `text-cyan`).
* **Disabled:** Muted, un-clickable states.

**Borders**
* **Subtle:** Very low opacity for structural definition (e.g., `white/5`).
* **Default:** Standard structural borders (e.g., `white/10`).
* **Strong:** Emphasized borders (e.g., `white/20`).
* **Focus:** Interactive focus rings (e.g., `accent-primary`).

**Status**
* **Success:** `#10B981` (Emerald)
* **Warning:** `#F59E0B` (Amber)
* **Error:** `#EF4444` (Red)
* **Info:** `#3B82F6` (Blue)

### Contrast & Accessibility Rules
All text and interactive color combinations must meet the appropriate WCAG contrast requirements against their actual background/surface. 

While `text-cyan` is provided as an interactive text token, its contrast must always be validated contextually. Be especially careful when applying cyan text, status colors as text, or disabled text against `bg-app`, `bg-surface`, `bg-surface-elevated`, or glass surfaces. Do not use color combinations that fail WCAG standards.

## Typography Scale
**Font Family:** Plus Jakarta Sans (sans-serif)

* `text-xs`: 12px / 16px line-height
* `text-sm`: 14px / 20px line-height
* `text-base`: 16px / 24px line-height
* `text-lg`: 18px / 28px line-height
* `text-xl`: 20px / 28px line-height
* `text-2xl`: 24px / 32px line-height
* `text-3xl`: 30px / 36px line-height

**Weights:** Regular (400), Medium (500), SemiBold (600), Bold (700).

**Numeric Data:** Use tabular numerals (`font-variant-numeric: tabular-nums`, Tailwind: `tabular-nums`) for rapidly changing numeric values (like live queue positions or timers) to prevent layout shifting. This is not required for every static number in the application.

## Spacing System
QueueFlow uses a **4px base spacing grid with an 8px visual rhythm where appropriate**.
* 4px (`1`), 8px (`2`), 12px (`3`), 16px (`4`), 24px (`6`), 32px (`8`), 48px (`12`), 64px (`16`).

## Border Radius (Squircles)
QueueFlow relies on soft, continuous rounding. Components must reference semantic design-system tokens rather than independently deciding on raw Tailwind utilities.

* `radius-control`: Approximate visual size of 12px. Used for inputs and buttons. (Tailwind implementation: `rounded-lg`)
* `radius-card`: Approximate visual size of 20px. Used for primary cards. (Tailwind implementation: `rounded-2xl`)
* `radius-modal`: Approximate visual size of 20px. Used for desktop dialogs. (Tailwind implementation: `rounded-2xl`)
* `radius-sheet`: Approximate visual size of 28px. Used for mobile bottom sheets and large surface areas. (Tailwind implementation: `rounded-3xl`)
* `radius-pill`: Continuous pill rounding. Used for status badges and circular avatars. (Tailwind implementation: `rounded-full`)

## Surfaces & Depth

### 1. Standard Surfaces
* Solid fill (`bg-surface`), 1px subtle inner border (`border-subtle`) for definition.

### 2. Glassmorphism (Selective)
Used strictly for elevated or transient surfaces (Top Nav, Modals, Dropdowns).
* **Token Implementation:** `bg-surface/70 backdrop-blur-md border border-default`
* **Rules:** Do not apply indiscriminately to large areas. Ensure text on glass surfaces remains highly legible and accessible.
* **Fallback:** On devices/browsers where `backdrop-filter` is unsupported or expensive, fallback to a solid `bg-surface-elevated`.

### 3. Neumorphism (Subtle)
Treated as a subtle supporting visual technique for physical tracks, empty states, or progress bar backgrounds.
* **Execution:** Recessed elements use a dark inner shadow to look structurally indented.
* **Rules:** Do not make every input or interactive element neumorphic. Never use for primary CTAs. Prioritize clarity and accessibility over decoration.

### 4. Elevation (Z-Axis)
* Level 0: App Background (`bg-app`)
* Level 1: Cards, standard content (`bg-surface`)
* Level 2: Sticky headers, floating action buttons (Glass or `bg-surface-elevated` + drop shadow)
* Level 3: Modals, Dialogs, Bottom Sheets (Glass + overlay background)

## States & Interaction

### Hover
* Shift background slightly lighter (`bg-surface-elevated`), or increase opacity of glass elements.

### Active/Pressed
* Interactive elements may use a subtle scale reduction for tactile feedback, generally in the approximate 0.97–0.99 range depending on component size and context. 
* Do not require every interactive element to scale (e.g., primary navigation, large cards, or text links may use different appropriate feedback).

### Focus
* Strong, visible keyboard focus is mandatory.
* Establish a semantic focus treatment that is clearly visible, meets accessibility expectations, works across dark surfaces and glass backgrounds, and can be implemented consistently. 
* A 2px cyan ring (e.g., `ring-2 ring-accent-primary ring-offset-2 ring-offset-app`) can remain the default implementation, but allow component-specific adaptation where necessary.

### Disabled
* Muted styling (`opacity-50 cursor-not-allowed`). Ensure disabled text contrast is still considered for accessibility against the background surface.

### Accent Glow Usage
* `accent-glow` is a restrained decorative/elevation treatment. It must never be required to communicate meaning, state, or action. 
* Avoid continuously animated glow effects unless there is a strong UX reason.

## Realtime Visual Feedback
Realtime status changes should be noticeable without creating visual noise. A brief cyan highlight/flash is intended for **meaningful state changes**, not every realtime data update.

* **Good candidates:** Ticket moves to "Next", ticket is called, queue status changes, important notification arrives.
* **Bad candidates:** A counter changing every second, rapid Firestore updates, every individual like/comment count update.

Realtime numeric values (like active queue counts) should generally update directly using tabular numerals without decorative animation.

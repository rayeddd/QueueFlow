# QueueFlow Responsive & Mobile Philosophy

QueueFlow is deployed as both a responsive Next.js web application and a Capacitor-packaged native mobile application. The design system must work naturally across both environments without treating mobile as a compressed afterthought.

## Breakpoint Philosophy
Tailwind's default breakpoints serve as the foundation:
* `sm`: 640px (Large phones, phablets)
* `md`: 768px (Tablets, iPads)
* `lg`: 1024px (Laptops)
* `xl`: 1280px (Desktop)

**Mobile-First:** Write core CSS for mobile constraints first, applying `md:` and `lg:` prefixes to scale up for larger screens.

## Touch Targets & Ergonomics
* **Minimum Hit Area:** All interactive elements (buttons, links, form inputs, map pins, toggle switches) must have a minimum interactive hit area of **44x44px**. 
* **Spacing:** Ensure adequate spacing between interactive elements to prevent accidental touches.
* **Ergonomics:** Frequently used actions and navigation controls should remain comfortably reachable on smaller screens. The exact navigation pattern will be defined later during information architecture/page architecture work.

## Layout Adaptation

### Desktop & Larger Screens (`md` and up)
* Larger screens may use available horizontal space for parallel content when this improves comprehension and task efficiency.
* Dialogs use centered Modals.
* Hover states are active and meaningful.

### Mobile & Capacitor (`default` to `sm`)
* Narrow screens should prioritize readable hierarchy and focused tasks.
* Narrow screens should generally favor vertical stacking. Compact horizontal groups are acceptable when controls remain readable, appropriately spaced, and comfortably tappable.
* Dialogs adapt into Bottom Sheets (`rounded-t-3xl`, sliding up from the bottom).
* Hover states do not exist (rely on `active`/`pressed` states for touch feedback).
* **Safe Areas:** Utilize CSS `env(safe-area-inset-bottom)` and `env(safe-area-inset-top)` to ensure UI elements are not obscured by iOS/Android notches, dynamic islands, or home indicator bars.

## Keyboard & Viewport Behavior
On mobile, focusing an input dynamically resizes the viewport via the virtual keyboard.
* Floating actions or glassy overlays must be carefully managed to prevent them from obscuring the input field itself during text entry.

## Typography & Spacing Scaling
* **Typography:** Display and heading sizes may step down on narrow screens to preserve hierarchy and avoid awkward wrapping. Body text should remain comfortably readable. Line length and spacing should remain appropriate across viewport sizes.
* **Spacing:** Padding and margins should tighten slightly on mobile to maximize usable screen real estate.

## Performance on Weaker Devices
Capacitor utilizes the native OS WebView. The system must degrade gracefully.
* **Glassmorphism Fallback:** Advanced visual effects such as backdrop blur must have graceful solid-surface fallbacks.
* **Animations:** Animation complexity should be reduced when accessibility settings or device constraints require it. `prefers-reduced-motion` is a mandatory accessibility consideration.
* **Environment Constraints:** Performance-sensitive effects should be continuously evaluated on lower-end Android/WebView environments.

## Component-Specific Responsive Rules

### Forms
* **Mobile:** Inputs take 100% width. Labels remain above inputs. 
* **Desktop:** Inputs can sit side-by-side in a grid if contextually related.

### Maps & Media
* Embedded maps must not accidentally hijack page scrolling on touch devices. Map interactions must provide a clear way to distinguish page scrolling from map manipulation, with the exact interaction defined at the component or page level.

### Dense Data / Tables
* Responsive data may use whichever representation best preserves comprehension, such as stacked rows, condensed data views, cards, key-value layouts, or controlled horizontal scrolling where appropriate. The eventual component design determines the best representation.

### Critical Realtime Responsiveness
* Responsive adaptation must not compromise critical live queue information. 
* Critical information (such as current queue position, ticket/token number, estimated wait time, queue state, and required next action) must remain prominent and understandable even on narrow screens. 
* Responsive adaptation should not hide or excessively compress critical live status merely to fit the viewport.

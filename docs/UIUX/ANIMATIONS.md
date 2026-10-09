# QueueFlow Animation & Motion System

This document outlines the Framer Motion animation principles for QueueFlow.

## Motion Philosophy
**"Motion is progress."**
Motion should communicate change, hierarchy, feedback, or continuity. Avoid animation simply for visual decoration. 

For a queue management system, movement implies momentum. When users move forward in a queue, the UI should reflect directional, forward-moving progress.

## Performance Principles (Critical)
QueueFlow relies heavily on real-time data. To prevent sluggishness:
* **Performance-Friendly Properties:** Prefer `transform` (scale, translate) and `opacity` for high-frequency and spatial animations. While they do not guarantee hardware acceleration, they are generally performance-friendly and tend to avoid expensive layout work.
* **Avoid Layout Thrashing:** Avoid unnecessary layout-triggering or paint-heavy animations (e.g., `width`, `height`, `box-shadow`, `backdrop-filter`), especially during realtime updates.
* **Selective Property Animation:** Other properties (like `color` or `background-color`) may be animated selectively when the performance impact is low and the visual benefit justifies it.
* **Realtime Restraint:** Do NOT animate every Firestore realtime update. If a counter increments rapidly, animating every change will cause severe visual noise and CPU strain.
* **Reduced Motion:** Always respect OS-level `prefers-reduced-motion` settings.

## Realtime Animation Interruption
Because QueueFlow handles frequent realtime updates, animations must behave predictably:
* Realtime animations must be interruptible.
* Stale animations must not accumulate. 
* A new meaningful state must supersede an outdated transition. 
* High-frequency updates should settle immediately rather than creating an animation queue. 

The UI should always prioritize accurately displaying the current state over completing an obsolete animation.

## Duration & Easing Scale
The following are recommended defaults, not rigid laws. Exact timing may vary by interaction importance, distance traveled, perceived responsiveness, accessibility, and device performance.
* **Fast / Micro-interactions:** `~150ms` (e.g., button press, hover states).
* **Medium / Component Entrance:** `~250ms` - `300ms` (e.g., card fade-in, dropdown open).
* **Slow / Page Transitions:** `~400ms` (e.g., modal slide-up, route changes).
* **Easing:** Use Framer Motion's spring physics with low bounce for physical elements (buttons), and ease-out curves (`easeOut`) for UI entrances.

## Specific Motion Patterns

### Page & Component Entrances
* **Pattern:** Fade in (`opacity: 0 -> 1`) combined with a slight upward drift (`translateY: 10px -> 0px`).
* **Staggered Entrances:** Staggering is an optional pattern for rendering lists. Use a small, restrained stagger adjusted according to list size and context. Avoid creating long cascading animations for large lists.

### Queue Position & Status Changes
* **Pattern:** Directional movement. When a ticket number advances (e.g., moving from #12 to #11), the old number slides UP and fades out, while the new number slides UP from the bottom and fades in. 
* **Meaning:** This specific upward/forward motion psychologically reinforces that the user is moving "up" in the line.
* **Constraint:** This pattern should only be used for **meaningful state changes** (e.g., queue position advancement). Do not use this blindly for every realtime numeric update. Rapidly changing background counters or noisy/high-frequency updates should update state directly without theatrical motion.

### Modals, Drawers & Sheets
* **Desktop Modals:** Subtle scale up and fade in. 
* **Mobile Bottom Sheets:** Slide up from the bottom of the screen. Follows natural thumb gestures.

### Interactive Feedback
* **Button Press:** A Framer Motion `whileTap={{ scale: 0.97 }}` provides a highly tactile, physical response to clicks. This is a recommended default; exact pressed-state intensity can vary by component and context, while remaining subtle and accessible.
* **Form Validation:** If an error occurs on submit, apply a gentle horizontal shake (spring physics) to the input field. Do not make it violent.

### Loading & Skeleton Motion
* **Pattern:** Shimmer effects may be used where they improve perceived loading continuity, but static skeletons are completely valid. 
* **Constraint:** If a shimmer/light-beam effect is used, prefer an efficient implementation such as translating an oversized gradient layer via `transform` rather than repeatedly animating `background-position`.

### AI Typing & Streaming
* **Pattern:** Sequential fade-in or subtle bouncing of three dots for "thinking" states. Text streaming in should appear instantly without per-character animation to reduce DOM thrashing, relying instead on standard React rendering.

### Ambient / Decorative Motion
* **Pattern:** Ambient effects must remain extremely lightweight and should prioritize responsiveness.
* **`will-change` Usage:** Do not indiscriminately apply `will-change: transform`. Use it selectively when it provides a measured performance benefit, as excessive use can consume resources.
* **Constraint:** Decoration is never more important than responsiveness. Reduced-motion users should not receive unnecessary decorative animation. Ambient effects should never compete with queue status or primary actions.

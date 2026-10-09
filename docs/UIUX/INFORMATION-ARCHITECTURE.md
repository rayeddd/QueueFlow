# QueueFlow Information Architecture Principles

This document defines the overarching principles for structuring and prioritizing information within QueueFlow. It explicitly does not dictate the final page routing, specific layouts, or screen architecture.

## General Information Hierarchy Principles
QueueFlow interfaces must prioritize absolute clarity over density. The hierarchy from top to bottom must answer the user's immediate questions:
1. "Where am I?" (Context/Location)
2. "What is my status?" (Queue position, estimated time, current state)
3. "What can I do next?" (Primary action)
4. "What else is happening?" (Secondary information, details, comments, history)

Clarity, strong visual hierarchy, progressive disclosure, and logical grouping of related information are core to the QueueFlow experience.

## Content Hierarchy
* **Primary (Highest visual prominence):** Critical queue status, live wait times, "Call Next" admin actions, ticket numbers. Prominence is achieved via scale, contrast, position, and typography.
* **Secondary:** Event details, location maps, host information, available appointment slots.
* **Tertiary:** Comments, ratings, historical data, settings.

## Navigation Principles
* **Contextual & State-Driven:** Navigation should adapt based on whether the user is actively in a queue or simply browsing. 
* **Mobile Ergonomics:** On mobile, frequently used navigation and critical actions should remain comfortably reachable within the thumb zone while respecting safe areas and avoiding obstruction of important content.
* **Progressive Disclosure:** Secondary contextual information should use progressive disclosure when persistent presentation would distract from the primary task. Hide complex configurations behind clear "reveal" interactions to keep the primary view uncluttered.

## Primary vs. Secondary Actions
* A view should generally have one clearly dominant primary action. Multiple equally important actions may exist when the user's task genuinely requires them (e.g., Accept / Decline, Confirm / Cancel, Save / Submit), but they should not compete unnecessarily for visual attention.
* **Secondary Actions:** Should be visually muted to avoid competing with the primary flow.

## Presenting Dense Information
* Choose the representation that best preserves comprehension and task efficiency at each viewport size.
* Avoid massive, multi-column data tables on mobile viewports. Use responsive alternatives like card-based lists where each card represents a self-contained entity. Tables may still be appropriate for genuinely tabular data on larger screens.
* Group related information logically using whitespace, spacing, and subtle surface treatments rather than harsh dividing lines.

## Realtime Information Prioritization
Realtime data (likes, active queue size, current ticket number) is a central part of the active queue experience.
* Important realtime state should have clear visual priority.
* Realtime information should be spatially predictable rather than scattered throughout the interface.
* Rapid updates should not cause visual noise. High-frequency values should update calmly.
* Meaningful state changes can receive stronger visual feedback to alert the user, while high-frequency counting should remain visually stable.

## Responsive Information Principles
* **Mobile:** Focus entirely on the immediate task. The hierarchy should support vertical stacking and rely heavily on progressive disclosure for secondary information.
* **Desktop/Large Screens:** Desktop layouts may use additional horizontal space to present related information simultaneously when doing so improves comprehension and does not compete with the primary task.
* **Functional Parity:** Regardless of how the information adapts, both environments must offer the exact same functional capabilities.

## AI & Predicted Information
* AI-generated or predicted information must be clearly distinguishable from verified system data through clear labeling and contextual wording.
* Use terminology such as “Estimated wait”, “Predicted wait time”, or “AI Assistant” to set proper user expectations. No dedicated AI visual branding is required or established.

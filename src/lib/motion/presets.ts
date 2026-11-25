"use client";

import type { Variants, Transition } from "framer-motion";

/**
 * Shared QueueFlow Framer Motion easing and timing tokens.
 * Aligned with docs/UIUX/ANIMATIONS.md: restrained, compositor-friendly, subtle motion.
 */
export const QF_EASE = [0.22, 1, 0.36, 1] as const;

export const QF_SPRING: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 28,
  mass: 0.9,
};

export const QF_FAST: Transition = {
  duration: 0.16,
  ease: QF_EASE,
};

export const QF_MEDIUM: Transition = {
  duration: 0.25,
  ease: QF_EASE,
};

export const TAP_SCALE = { scale: 0.97 } as const;

export const pageSectionVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: QF_MEDIUM,
  },
};

export const tabPanelVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: QF_EASE },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.14, ease: QF_EASE },
  },
};

export const modalBackdropVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.18, ease: QF_EASE } },
  exit: { opacity: 0, transition: { duration: 0.15, ease: QF_EASE } },
};

export const modalPanelVariants: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: QF_SPRING,
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.97,
    transition: { duration: 0.16, ease: QF_EASE },
  },
};

export const feedbackVariants: Variants = {
  hidden: { opacity: 0, y: -4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: QF_FAST,
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.12, ease: QF_EASE },
  },
};

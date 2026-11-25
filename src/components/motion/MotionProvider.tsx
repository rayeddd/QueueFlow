"use client";

import React from "react";
import { MotionConfig } from "framer-motion";

/**
 * Global Framer Motion configuration honoring OS/user prefers-reduced-motion preferences.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}


import React from "react";

interface QueueFlowLogoProps {
  /**
   * Display variant:
   * - 'icon': Just the 3-squircle phase nodes mark
   * - 'full': Mark with horizontal "QueueFlow" typography
   * - 'stacked': Centered mark with typography underneath
   */
  variant?: "icon" | "full" | "stacked";
  /**
   * Predefined or custom size
   */
  size?: "sm" | "md" | "lg" | "xl" | number;
  /**
   * Optional sub-brand tagline
   */
  showTagline?: boolean;
  /**
   * Optional extra container classes
   */
  className?: string;
  /**
   * Optional custom accessible label
   */
  "aria-label"?: string;
}

const sizeMap = {
  sm: { icon: 28, text: "text-lg", gap: "gap-2", subText: "text-[9px]" },
  md: { icon: 40, text: "text-2xl", gap: "gap-3", subText: "text-[10px]" },
  lg: { icon: 56, text: "text-3xl", gap: "gap-3.5", subText: "text-xs" },
  xl: { icon: 72, text: "text-4xl", gap: "gap-4", subText: "text-sm" },
};

export function QueueFlowIcon({
  size = 40,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      <defs>
        {/* Soft Cyan Ambient Glow behind Node 3 */}
        <filter id="qf-comp-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="26" result="blur" />
          <feColorMatrix
            type="matrix"
            values="
              0 0 0 0 0.28
              0 0 0 0 0.72
              0 0 0 0 0.80
              0 0 0 0 0.55 0"
          />
          <feMerge>
            <feMergeNode />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        {/* Shadows */}
        <filter id="qf-comp-shadow-2" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="2" dy="8" stdDeviation="14" floodColor="#111927" floodOpacity="0.18" />
        </filter>
        <filter id="qf-comp-shadow-1" x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="6" stdDeviation="12" floodColor="#111927" floodOpacity="0.10" />
        </filter>

        {/* Node 1: Lavender / Cool Indigo (The Queue/Past) */}
        <linearGradient id="qf-comp-node1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#DFE3F0" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#C8CCE0" stopOpacity="0.86" />
        </linearGradient>

        {/* Node 2: Slate Indigo to Cyan Bridge (The Transition) */}
        <linearGradient id="qf-comp-node2" x1="10%" y1="90%" x2="90%" y2="10%">
          <stop offset="0%" stopColor="#526680" stopOpacity="0.98" />
          <stop offset="40%" stopColor="#628298" stopOpacity="0.95" />
          <stop offset="75%" stopColor="#6FA0AD" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#7EB4BE" stopOpacity="0.96" />
        </linearGradient>

        {/* Node 3: Soft Luminous Cyan (The Future/Service) */}
        <linearGradient id="qf-comp-node3" x1="15%" y1="85%" x2="85%" y2="15%">
          <stop offset="0%" stopColor="#70BAC6" stopOpacity="0.92" />
          <stop offset="50%" stopColor="#84C8D3" stopOpacity="0.89" />
          <stop offset="100%" stopColor="#9ED8E2" stopOpacity="0.93" />
        </linearGradient>

        {/* Highlight Rims */}
        <linearGradient id="qf-comp-rim3" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.70" />
          <stop offset="100%" stopColor="#E2F7FA" stopOpacity="0.90" />
        </linearGradient>

        <linearGradient id="qf-comp-rim2" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
          <stop offset="50%" stopColor="#E2E8F0" stopOpacity="0.40" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.80" />
        </linearGradient>
      </defs>

      <g id="queueflow-mark">
        {/* Node 1: Bottom-Left (The Past / Waiting in Queue) */}
        <rect
          x="28"
          y="256"
          width="228"
          height="228"
          rx="68"
          ry="68"
          fill="url(#qf-comp-node1)"
          filter="url(#qf-comp-shadow-1)"
          stroke="rgba(255, 255, 255, 0.45)"
          strokeWidth="1.5"
        />

        {/* Node 2: Center (The Transition / Progression) */}
        <rect
          x="142"
          y="142"
          width="228"
          height="228"
          rx="68"
          ry="68"
          fill="url(#qf-comp-node2)"
          filter="url(#qf-comp-shadow-2)"
          stroke="url(#qf-comp-rim2)"
          strokeWidth="1.8"
        />

        {/* Ambient Cyan Glow behind Node 3 */}
        <rect
          x="256"
          y="28"
          width="228"
          height="228"
          rx="68"
          ry="68"
          fill="#72BCC8"
          opacity="0.6"
          filter="url(#qf-comp-glow)"
        />

        {/* Node 3: Top-Right (The Future / Being Served) */}
        <rect
          x="256"
          y="28"
          width="228"
          height="228"
          rx="68"
          ry="68"
          fill="url(#qf-comp-node3)"
          stroke="url(#qf-comp-rim3)"
          strokeWidth="2.2"
        />
      </g>
    </svg>
  );
}

export function QueueFlowLogo({
  variant = "full",
  size = "md",
  showTagline = false,
  className = "",
  "aria-label": ariaLabel = "QueueFlow logo",
}: QueueFlowLogoProps) {
  const isCustomSize = typeof size === "number";
  const config = isCustomSize ? sizeMap.md : sizeMap[size];
  const iconPixelSize = isCustomSize ? size : config.icon;

  if (variant === "icon") {
    return (
      <div
        role="img"
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-center ${className}`}
      >
        <QueueFlowIcon size={iconPixelSize} />
      </div>
    );
  }

  const isStacked = variant === "stacked";

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={`inline-flex ${
        isStacked ? "flex-col items-center text-center gap-2" : `items-center ${config.gap}`
      } ${className}`}
    >
      <QueueFlowIcon size={iconPixelSize} />
      <div className={`flex flex-col leading-none ${isStacked ? "items-center" : "items-start"}`}>
        <span
          className={`font-sans font-bold tracking-tight text-white ${
            isCustomSize ? "text-2xl" : config.text
          }`}
        >
          Queue
          <span className="bg-gradient-to-r from-cyan-400 to-cyan-500 bg-clip-text text-transparent">
            Flow
          </span>
        </span>
        {showTagline && (
          <span
            className={`font-semibold tracking-[0.2em] text-slate-400 mt-1 uppercase ${config.subText}`}
          >
            Smart Queuing
          </span>
        )}
      </div>
    </div>
  );
}

export default QueueFlowLogo;

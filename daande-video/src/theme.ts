/**
 * Tokens du design system Daandé (Linear-inspired, dark natif).
 * Miroir de src/styles/design-tokens.css du projet principal.
 */

export const colors = {
  bg: "#08090a",
  bgDeep: "#010102",
  bgPanel: "#0f1011",
  surface: "rgba(255,255,255,0.028)",
  surface2: "rgba(255,255,255,0.05)",
  tint02: "rgba(255,255,255,0.02)",
  tint04: "rgba(255,255,255,0.04)",

  fg: "#f7f8f8",
  fg2: "#d0d6e0",
  fg3: "#9ea3ad",
  fg4: "#7d818a",
  fg5: "#4a4d54",

  brand: "#5e6ad2",
  brandAccent: "#7170ff",
  brandHi: "#828fff",

  success: "#10b981",
  warning: "#fbbf24",
  danger: "#ef4444",

  border: "rgba(255,255,255,0.10)",
  borderSubtle: "rgba(255,255,255,0.07)",
  borderStrong: "rgba(255,255,255,0.18)",
} as const;

export const fonts = {
  sans: "Inter, -apple-system, system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, Menlo, monospace",
} as const;

/** Courbe d'easing signature — identique au cubic-bezier des écrans Daandé. */
export const EASE = [0.16, 1, 0.3, 1] as const;
export const EASE_INOUT = [0.65, 0, 0.35, 1] as const;

export const VIDEO = {
  fps: 30,
  width: 1920,
  height: 1080,
  durationInFrames: 2700,
} as const;

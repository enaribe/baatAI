import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { colors, EASE, fonts } from "../theme";

/** Fond plein écran : near-black + halo radial indigo discret. */
export const Backdrop: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      background: colors.bg,
      overflow: "hidden",
      fontFamily: fonts.sans,
    }}
  >
    <div
      style={{
        position: "absolute",
        top: "-30%",
        left: "50%",
        transform: "translateX(-50%)",
        width: 1400,
        height: 1400,
        borderRadius: "50%",
        background:
          "radial-gradient(circle, rgba(94,106,210,0.16) 0%, rgba(94,106,210,0) 62%)",
      }}
    />
    {children}
  </div>
);

/**
 * Fait apparaître ses enfants : fade + léger glissement vertical.
 * `delay` et `duration` en frames, relatifs à la séquence courante.
 */
export const FadeUp: React.FC<{
  delay?: number;
  duration?: number;
  distance?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ delay = 0, duration = 22, distance = 28, children, style }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [delay, delay + duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });
  return (
    <div
      style={{
        opacity: p,
        transform: `translateY(${(1 - p) * distance}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/** Étiquette mono en capitales — kicker de section. */
export const Kicker: React.FC<{ children: React.ReactNode; tone?: string }> = ({
  children,
  tone = colors.brandHi,
}) => (
  <span
    style={{
      fontFamily: fonts.mono,
      fontSize: 16,
      fontWeight: 500,
      letterSpacing: "0.22em",
      textTransform: "uppercase",
      color: tone,
    }}
  >
    {children}
  </span>
);

/** Pastille numérotée d'étape. */
export const StepBadge: React.FC<{ n: number }> = ({ n }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      gap: 14,
    }}
  >
    <div
      style={{
        width: 40,
        height: 40,
        borderRadius: 10,
        background: colors.surface2,
        border: `1px solid ${colors.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: fonts.mono,
        fontSize: 17,
        fontWeight: 500,
        color: colors.fg,
      }}
    >
      {n}
    </div>
    <span
      style={{
        fontFamily: fonts.mono,
        fontSize: 14,
        letterSpacing: "0.16em",
        textTransform: "uppercase",
        color: colors.fg4,
      }}
    >
      Étape {n} / 5
    </span>
  </div>
);

/** Carte surface — fenêtre produit avec chrome macOS optionnel. */
export const Panel: React.FC<{
  width?: number | string;
  children: React.ReactNode;
  chrome?: boolean;
  url?: string;
  style?: React.CSSProperties;
}> = ({ width = 720, children, chrome = false, url, style }) => (
  <div
    style={{
      width,
      borderRadius: 14,
      background: colors.bgPanel,
      border: `1px solid ${colors.border}`,
      overflow: "hidden",
      boxShadow: "0 30px 80px -20px rgba(0,0,0,0.7)",
      ...style,
    }}
  >
    {chrome && (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "14px 18px",
          borderBottom: `1px solid ${colors.borderSubtle}`,
        }}
      >
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <div
            key={c}
            style={{ width: 12, height: 12, borderRadius: 999, background: c }}
          />
        ))}
        {url && (
          <div
            style={{
              marginLeft: 14,
              flex: 1,
              height: 28,
              borderRadius: 999,
              background: colors.tint02,
              border: `1px solid ${colors.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              padding: "0 14px",
              fontFamily: fonts.mono,
              fontSize: 12,
              color: colors.fg4,
            }}
          >
            {url}
          </div>
        )}
      </div>
    )}
    {children}
  </div>
);

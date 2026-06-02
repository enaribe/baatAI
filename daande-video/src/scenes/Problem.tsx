import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { Backdrop, FadeUp, Kicker } from "../components/Primitives";
import { colors, EASE, fonts } from "../theme";

const LANGUES = [
  { nom: "Wolof", iso: "wol", locuteurs: "~10–12 M" },
  { nom: "Pulaar", iso: "fuc", locuteurs: "~5 M" },
  { nom: "Sereer", iso: "srr", locuteurs: "~1–1,5 M" },
  { nom: "Bambara", iso: "bam", locuteurs: "~14–15 M" },
];

/** Scène 2 — Le problème. 0–240 (8s). */
export const Problem: React.FC = () => {
  const frame = useCurrentFrame();

  // Compteur 0 → 4 langues pilotes.
  const count = Math.round(
    interpolate(frame, [40, 95], [0, 4], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(...EASE),
    }),
  );
  const outOpacity = interpolate(frame, [216, 240], [1, 0], {
    extrapolateLeft: "clamp",
  });

  return (
    <AbsoluteFill>
      <Backdrop>
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "center",
            opacity: outOpacity,
          }}
        >
          <FadeUp delay={4} duration={20}>
            <Kicker tone={colors.warning}>Pilote initial</Kicker>
          </FadeUp>

          <FadeUp delay={14} duration={22}>
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 4,
                marginTop: 26,
              }}
            >
              <span
                style={{
                  fontSize: 168,
                  fontWeight: 590,
                  letterSpacing: "-0.05em",
                  color: colors.fg,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {count}
              </span>
              <span
                style={{
                  fontSize: 80,
                  fontWeight: 510,
                  color: colors.brandHi,
                }}
              >
                langues
              </span>
            </div>
          </FadeUp>

          <FadeUp delay={28} duration={22}>
            <p
              style={{
                margin: "8px 0 0",
                fontSize: 26,
                color: colors.fg2,
                textAlign: "center",
                maxWidth: 760,
              }}
            >
              Les langues locales sont encore peu représentées
              <br />
              dans les modèles d'IA vocale actuels.
              <br />
              Daandé démarre avec ces langues, puis s'adapte à toute langue.
            </p>
          </FadeUp>

          <FadeUp delay={86} duration={22}>
            <div style={{ display: "flex", gap: 16, marginTop: 56 }}>
              {LANGUES.map((l, i) => {
                const local = frame - (96 + i * 7);
                const p = interpolate(local, [0, 20], [0, 1], {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                  easing: Easing.bezier(...EASE),
                });
                return (
                  <div
                    key={l.iso}
                    style={{
                      opacity: p,
                      transform: `translateY(${(1 - p) * 20}px)`,
                      width: 196,
                      padding: "22px 24px",
                      borderRadius: 12,
                      background: colors.surface,
                      border: `1px solid ${colors.border}`,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 24,
                        fontWeight: 510,
                        color: colors.fg,
                      }}
                    >
                      {l.nom}
                    </div>
                    <div
                      style={{
                        fontFamily: fonts.mono,
                        fontSize: 12,
                        color: colors.fg4,
                        marginTop: 4,
                        letterSpacing: "0.08em",
                      }}
                    >
                      ISO 639-3 · {l.iso}
                    </div>
                    <div
                      style={{
                        fontSize: 15,
                        color: colors.fg3,
                        marginTop: 14,
                      }}
                    >
                      {l.locuteurs} locuteurs estimés
                    </div>
                  </div>
                );
              })}
            </div>
          </FadeUp>
        </AbsoluteFill>
      </Backdrop>
    </AbsoluteFill>
  );
};

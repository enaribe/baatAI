import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { StepLayout } from "../components/StepLayout";
import { Panel } from "../components/Primitives";
import { colors, EASE, fonts } from "../theme";

interface Metric {
  label: string;
  unit: string;
  target: number;
  display: (v: number) => string;
  good: boolean;
}

const METRICS: Metric[] = [
  { label: "SNR", unit: "dB", target: 38, display: (v) => v.toFixed(0), good: true },
  { label: "Clipping", unit: "%", target: 0.2, display: (v) => v.toFixed(1), good: true },
  { label: "Silence", unit: "%", target: 8, display: (v) => v.toFixed(0), good: true },
];

const QualityVisual: React.FC = () => {
  const frame = useCurrentFrame();

  // Badge "validé" qui apparaît après le scan des métriques.
  const validP = interpolate(frame, [150, 172], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });

  return (
    <Panel width={760}>
      <div style={{ padding: 32 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <div
              style={{
                fontFamily: fonts.mono,
                fontSize: 12,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: colors.fg4,
              }}
            >
              Contrôle qualité · automatique
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 510,
                color: colors.fg,
                marginTop: 8,
              }}
            >
              recording_0142.webm
            </div>
          </div>

          {/* Badge validé */}
          <div
            style={{
              opacity: validP,
              transform: `scale(${0.85 + validP * 0.15})`,
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 14px",
              borderRadius: 999,
              background: "rgba(16,185,129,0.1)",
              border: `1px solid rgba(16,185,129,0.3)`,
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: colors.success,
              }}
            />
            <span
              style={{
                fontSize: 14,
                fontWeight: 510,
                color: colors.success,
              }}
            >
              Segment validé
            </span>
          </div>
        </div>

        {/* Métriques */}
        <div style={{ display: "flex", gap: 16, marginTop: 26 }}>
          {METRICS.map((m, i) => {
            const local = frame - (36 + i * 22);
            const v = interpolate(local, [0, 30], [0, m.target], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(...EASE),
            });
            const op = interpolate(local, [0, 14], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            return (
              <div
                key={m.label}
                style={{
                  flex: 1,
                  opacity: op,
                  padding: "20px 22px",
                  borderRadius: 12,
                  background: colors.surface,
                  border: `1px solid ${colors.border}`,
                }}
              >
                <div
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 12,
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                    color: colors.fg4,
                  }}
                >
                  {m.label}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 4,
                    marginTop: 10,
                  }}
                >
                  <span
                    style={{
                      fontSize: 38,
                      fontWeight: 590,
                      color: colors.fg,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {m.display(v)}
                  </span>
                  <span style={{ fontSize: 18, color: colors.fg3 }}>
                    {m.unit}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            marginTop: 20,
            fontSize: 14,
            color: colors.fg4,
          }}
        >
          Chaque enregistrement est analysé en quelques secondes — bruit,
          saturation, silence. Les segments hors-norme sont rejetés
          automatiquement.
        </div>
      </div>
    </Panel>
  );
};

/** Scène 6 — Étape 4. 0–390 (13s). */
export const Step4Quality: React.FC = () => (
  <StepLayout
    n={4}
    title="La qualité, vérifiée pour vous"
    description="Un pipeline de traitement analyse chaque segment : rapport signal/bruit, clipping, ratio de silence. Vous ne gardez que des données propres."
    durationInFrames={390}
    visual={<QualityVisual />}
  />
);

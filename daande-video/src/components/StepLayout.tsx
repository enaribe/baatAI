import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Backdrop, FadeUp, StepBadge } from "./Primitives";
import { colors } from "../theme";

interface StepLayoutProps {
  n: number;
  title: string;
  description: string;
  /** Durée totale de la séquence, pour le fondu de sortie. */
  durationInFrames: number;
  visual: React.ReactNode;
}

/**
 * Mise en page commune aux 5 étapes du flow produit :
 * colonne texte (badge + titre + description) à gauche, mockup à droite.
 */
export const StepLayout: React.FC<StepLayoutProps> = ({
  n,
  title,
  description,
  durationInFrames,
  visual,
}) => {
  const frame = useCurrentFrame();
  const outOpacity = interpolate(
    frame,
    [durationInFrames - 22, durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp" },
  );

  return (
    <AbsoluteFill>
      <Backdrop>
        <AbsoluteFill
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 96,
            padding: "0 140px",
            opacity: outOpacity,
          }}
        >
          <div style={{ width: 520, flexShrink: 0 }}>
            <FadeUp delay={4} duration={20}>
              <StepBadge n={n} />
            </FadeUp>
            <FadeUp delay={12} duration={24}>
              <h2
                style={{
                  margin: "28px 0 0",
                  fontSize: 56,
                  fontWeight: 510,
                  lineHeight: 1.08,
                  letterSpacing: "-0.035em",
                  color: colors.fg,
                }}
              >
                {title}
              </h2>
            </FadeUp>
            <FadeUp delay={24} duration={24}>
              <p
                style={{
                  margin: "22px 0 0",
                  fontSize: 22,
                  lineHeight: 1.6,
                  color: colors.fg3,
                }}
              >
                {description}
              </p>
            </FadeUp>
          </div>

          <FadeUp delay={20} duration={28} distance={40}>
            {visual}
          </FadeUp>
        </AbsoluteFill>
      </Backdrop>
    </AbsoluteFill>
  );
};

import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { Backdrop, FadeUp } from "../components/Primitives";
import { Logo } from "../components/Logo";
import { Waveform } from "../components/Waveform";
import { colors, EASE, fonts } from "../theme";

/** Scène 8 — CTA final. 0–330 (11s). */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();

  const ctaScale = interpolate(frame, [56, 84], [0.9, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });

  return (
    <AbsoluteFill>
      <Backdrop>
        {/* Waveform de fond, discrète */}
        <AbsoluteFill
          style={{
            alignItems: "center",
            justifyContent: "flex-end",
            paddingBottom: 0,
          }}
        >
          <div style={{ opacity: 0.12 }}>
            <Waveform width={1920} height={360} bars={120} />
          </div>
        </AbsoluteFill>

        <AbsoluteFill
          style={{ alignItems: "center", justifyContent: "center" }}
        >
          <FadeUp delay={4} duration={22}>
            <Logo size={64} />
          </FadeUp>

          <FadeUp delay={18} duration={26}>
            <h2
              style={{
                margin: "40px 0 0",
                fontSize: 68,
                fontWeight: 510,
                lineHeight: 1.06,
                letterSpacing: "-0.04em",
                color: colors.fg,
                textAlign: "center",
              }}
            >
              Construisez le dataset
              <br />
              que personne d'autre n'a.
            </h2>
          </FadeUp>

          <FadeUp delay={34} duration={24}>
            <p
              style={{
                margin: "24px 0 0",
                fontSize: 23,
                color: colors.fg3,
                textAlign: "center",
              }}
            >
              Pilote : Wolof · Pulaar · Sereer · Bambara · adaptable à toute langue
            </p>
          </FadeUp>

          <div
            style={{
              transform: `scale(${ctaScale})`,
              marginTop: 48,
              display: "flex",
              alignItems: "center",
              gap: 18,
            }}
          >
            <div
              style={{
                padding: "16px 32px",
                borderRadius: 10,
                background: `linear-gradient(180deg, #ffffff, #d9dce0)`,
                color: colors.bg,
                fontSize: 20,
                fontWeight: 590,
              }}
            >
              Rejoindre la beta
            </div>
            <div
              style={{
                fontFamily: fonts.mono,
                fontSize: 19,
                color: colors.fg2,
                letterSpacing: "0.02em",
              }}
            >
              daande.dev
            </div>
          </div>
        </AbsoluteFill>
      </Backdrop>
    </AbsoluteFill>
  );
};

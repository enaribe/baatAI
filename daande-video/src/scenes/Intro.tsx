import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { Backdrop, FadeUp } from "../components/Primitives";
import { Logo } from "../components/Logo";
import { Waveform } from "../components/Waveform";
import { colors, EASE } from "../theme";

/** Scène 1 — Logo + tagline. 0–180 (6s). */
export const Intro: React.FC = () => {
  const frame = useCurrentFrame();

  const logoScale = interpolate(frame, [0, 28], [0.86, 1], {
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });
  const logoOpacity = interpolate(frame, [0, 22], [0, 1], {
    extrapolateRight: "clamp",
  });
  const outOpacity = interpolate(frame, [156, 180], [1, 0], {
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
          <div
            style={{
              transform: `scale(${logoScale})`,
              opacity: logoOpacity,
            }}
          >
            <Logo size={96} />
          </div>

          <FadeUp delay={32} duration={26}>
            <h1
              style={{
                margin: "44px 0 0",
                fontSize: 76,
                fontWeight: 510,
                lineHeight: 1.04,
                letterSpacing: "-0.04em",
                color: colors.fg,
                textAlign: "center",
              }}
            >
              Les voix de l'Afrique,
              <br />
              prêtes pour l'IA.
            </h1>
          </FadeUp>

          <FadeUp delay={50} duration={24}>
            <p
              style={{
                margin: "26px 0 0",
                fontSize: 24,
                fontWeight: 400,
                color: colors.fg3,
                textAlign: "center",
                maxWidth: 720,
              }}
            >
              La plateforme de création de datasets vocaux
              <br />
              pour les langues peu représentées.
            </p>
          </FadeUp>

          <FadeUp delay={70} duration={26} style={{ marginTop: 56 }}>
            <div style={{ opacity: 0.5 }}>
              <Waveform width={520} height={70} bars={40} />
            </div>
          </FadeUp>
        </AbsoluteFill>
      </Backdrop>
    </AbsoluteFill>
  );
};

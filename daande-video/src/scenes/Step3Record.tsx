import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Backdrop, FadeUp, StepBadge } from "../components/Primitives";
import { Waveform } from "../components/Waveform";
import { colors, fonts } from "../theme";

/** Mockup d'un téléphone affichant la RecordPage de Daandé. */
const PhoneMock: React.FC = () => {
  const frame = useCurrentFrame();

  // Le micro "pulse" pendant l'enregistrement (frames 60–150).
  const recording = frame >= 60 && frame < 150;
  const pulse = recording
    ? 1 + Math.sin(frame * 0.35) * 0.04
    : 1;
  const ringOpacity = recording
    ? 0.5 + Math.sin(frame * 0.35) * 0.3
    : 0;

  // Progression du compteur de phrases.
  const recorded = interpolate(frame, [150, 165], [11, 12], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        width: 360,
        height: 760,
        borderRadius: 52,
        background: colors.bg,
        border: `2px solid ${colors.borderStrong}`,
        boxShadow: "0 40px 90px -20px rgba(0,0,0,0.8)",
        padding: 16,
        position: "relative",
      }}
    >
      {/* Notch */}
      <div
        style={{
          position: "absolute",
          top: 16,
          left: "50%",
          transform: "translateX(-50%)",
          width: 130,
          height: 26,
          borderRadius: 999,
          background: colors.bg,
          zIndex: 2,
        }}
      />
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 40,
          background: colors.bg,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Zone haute — compteur */}
        <div
          style={{
            paddingTop: 56,
            textAlign: "center",
          }}
        >
          <div
            style={{
              fontFamily: fonts.mono,
              fontSize: 13,
              letterSpacing: "0.16em",
              color: colors.fg4,
            }}
          >
            {Math.round(recorded)} / 240 ENREGISTRÉES
          </div>
          <div
            style={{
              margin: "12px 28px 0",
              height: 4,
              borderRadius: 999,
              background: colors.surface2,
            }}
          >
            <div
              style={{
                width: `${(recorded / 240) * 100}%`,
                height: "100%",
                borderRadius: 999,
                background: colors.brandAccent,
              }}
            />
          </div>
        </div>

        {/* Zone centrale — la phrase */}
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 32px",
          }}
        >
          <div
            style={{
              fontSize: 30,
              fontWeight: 510,
              lineHeight: 1.4,
              color: colors.fg,
              textAlign: "center",
            }}
          >
            Ndax mën nga ma jox ndox ?
          </div>
        </div>

        {/* Zone basse — micro + waveform */}
        <div
          style={{
            height: 240,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 24,
          }}
        >
          <div style={{ height: 60, opacity: recording ? 1 : 0.25 }}>
            <Waveform
              width={260}
              height={60}
              bars={28}
              amplitude={recording ? 1 : 0.15}
              color={colors.brandHi}
            />
          </div>

          <div style={{ position: "relative" }}>
            {/* Halo pulsant */}
            <div
              style={{
                position: "absolute",
                inset: -18,
                borderRadius: 999,
                border: `2px solid ${colors.brandAccent}`,
                opacity: ringOpacity,
              }}
            />
            <div
              style={{
                width: 92,
                height: 92,
                borderRadius: 999,
                background: recording
                  ? colors.danger
                  : `linear-gradient(150deg, ${colors.brandAccent}, ${colors.brand})`,
                transform: `scale(${pulse})`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: recording ? 28 : 34,
                  height: recording ? 28 : 34,
                  borderRadius: recording ? 7 : 999,
                  background: "#fff",
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/** Scène 5 — Étape 3 : enregistrement mobile. 0–480 (16s). */
export const Step3Record: React.FC = () => {
  const frame = useCurrentFrame();
  const outOpacity = interpolate(frame, [458, 480], [1, 0], {
    extrapolateLeft: "clamp",
  });

  return (
    <AbsoluteFill>
      <Backdrop>
        <AbsoluteFill
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 110,
            padding: "0 150px",
            opacity: outOpacity,
          }}
        >
          <div style={{ width: 520, flexShrink: 0 }}>
            <FadeUp delay={4} duration={20}>
              <StepBadge n={3} />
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
                Le locuteur enregistre,
                <br />
                phrase par phrase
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
                Une interface pensée pour le mobile et les connexions
                instables. La phrase s'affiche, le locuteur lit, et passe à la
                suivante. Upload résumable, même en 3G.
              </p>
            </FadeUp>
          </div>

          <FadeUp delay={18} duration={30} distance={48}>
            <PhoneMock />
          </FadeUp>
        </AbsoluteFill>
      </Backdrop>
    </AbsoluteFill>
  );
};

import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { StepLayout } from "../components/StepLayout";
import { Panel } from "../components/Primitives";
import { colors, EASE, fonts } from "../theme";

const FORMATS = [
  { nom: "LJSpeech", desc: "metadata.csv + wavs/", selected: true },
  { nom: "HuggingFace", desc: "dataset Parquet + audio", selected: false },
  { nom: "CSV + WAV", desc: "archive brute", selected: false },
];

const ExportVisual: React.FC = () => {
  const frame = useCurrentFrame();

  // Barre de progression d'export.
  const progress = interpolate(frame, [70, 150], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });
  const done = progress >= 100;

  return (
    <Panel width={760} chrome url="daande.dev/project/corpus-wolof/exports">
      <div style={{ padding: 32 }}>
        <div
          style={{
            fontFamily: fonts.mono,
            fontSize: 12,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: colors.fg4,
          }}
        >
          Exporter le dataset
        </div>

        {/* Choix de format */}
        <div style={{ display: "flex", gap: 12, marginTop: 18 }}>
          {FORMATS.map((f, i) => {
            const local = frame - (20 + i * 10);
            const op = interpolate(local, [0, 14], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            return (
              <div
                key={f.nom}
                style={{
                  flex: 1,
                  opacity: op,
                  padding: "16px 18px",
                  borderRadius: 10,
                  background: f.selected
                    ? "rgba(113,112,255,0.08)"
                    : colors.surface,
                  border: `1px solid ${
                    f.selected ? "rgba(113,112,255,0.35)" : colors.border
                  }`,
                }}
              >
                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 510,
                    color: f.selected ? colors.brandHi : colors.fg2,
                  }}
                >
                  {f.nom}
                </div>
                <div
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 11,
                    color: colors.fg4,
                    marginTop: 4,
                  }}
                >
                  {f.desc}
                </div>
              </div>
            );
          })}
        </div>

        {/* Barre de progression */}
        <div style={{ marginTop: 24 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 13,
              fontFamily: fonts.mono,
              color: colors.fg3,
              marginBottom: 8,
            }}
          >
            <span>{done ? "dataset-wolof-v1.zip" : "Génération…"}</span>
            <span>{Math.round(progress)}%</span>
          </div>
          <div
            style={{
              height: 8,
              borderRadius: 999,
              background: colors.surface2,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${progress}%`,
                height: "100%",
                borderRadius: 999,
                background: done
                  ? colors.success
                  : `linear-gradient(90deg, ${colors.brand}, ${colors.brandAccent})`,
              }}
            />
          </div>
        </div>

        {/* Stats finales */}
        <div
          style={{
            display: "flex",
            gap: 30,
            marginTop: 22,
            opacity: interpolate(frame, [150, 170], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            }),
          }}
        >
          {[
            ["3 280", "segments"],
            ["4 h 12", "audio validé"],
            ["22 kHz", "mono · wav"],
          ].map(([v, l]) => (
            <div key={l}>
              <div
                style={{
                  fontSize: 28,
                  fontWeight: 590,
                  color: colors.fg,
                }}
              >
                {v}
              </div>
              <div style={{ fontSize: 13, color: colors.fg4, marginTop: 2 }}>
                {l}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
};

/** Scène 7 — Étape 5. 0–360 (12s). */
export const Step5Export: React.FC = () => (
  <StepLayout
    n={5}
    title="Exportez, prêt à entraîner"
    description="Téléchargez votre corpus au format LJSpeech, HuggingFace ou CSV+WAV. Plus de préparation manuelle — le dataset part directement dans votre pipeline ASR ou TTS."
    durationInFrames={360}
    visual={<ExportVisual />}
  />
);

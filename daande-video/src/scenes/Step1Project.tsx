import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { StepLayout } from "../components/StepLayout";
import { Panel } from "../components/Primitives";
import { colors, EASE, fonts } from "../theme";

const CONTENT_MODES = [
  {
    label: "À partir d'un thème",
    detail: "L'IA génère des sous-thèmes puis les phrases",
    tone: colors.brandHi,
  },
  {
    label: "Saisir manuellement",
    detail: "Coller directement le contenu texte",
    tone: colors.fg2,
  },
  {
    label: "Importer + traduire",
    detail: "Document français → wolof, éditable",
    tone: colors.success,
  },
];

const SOURCE_ROWS = [
  {
    label: "Thème IA",
    value: "240 phrases courtes pour un centre d'appel bancaire",
  },
  {
    label: "Manuel",
    value: "Naka nga def ? Dama bëgg a xam sama solde.",
  },
  {
    label: "Français",
    value: "Je veux ouvrir un compte → Bëgg naa ubbi kontu.",
  },
];

const PHRASES = [
  "Dama bëgg a xam sama solde.",
  "Bëgg naa ubbi kontu bu bees.",
  "Ndax mën nga ma jox ndimbal ?",
  "Fay bi am na ci sama kontu.",
];

/** Mockup : les 3 chemins de création de contenu → phrases prêtes. */
const ProjectVisual: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <Panel width={820} chrome url="daande.dev/project/new">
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
          Nouveau projet
        </div>
        <div
          style={{
            fontSize: 27,
            fontWeight: 510,
            color: colors.fg,
            marginTop: 10,
          }}
        >
          Ajoutez vos phrases
        </div>

        {/* Choix de source texte */}
        <div
          style={{
            marginTop: 22,
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 10,
          }}
        >
          {CONTENT_MODES.map((mode, i) => {
            const local = frame - (20 + i * 10);
            const op = interpolate(local, [0, 18], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(...EASE),
            });
            return (
              <div
                key={mode.label}
                style={{
                  opacity: op,
                  transform: `translateY(${(1 - op) * 12}px)`,
                  borderRadius: 10,
                  background: i === 0 ? "rgba(113,112,255,0.12)" : colors.surface,
                  border: `1px solid ${
                    i === 0 ? "rgba(113,112,255,0.36)" : colors.borderSubtle
                  }`,
                  padding: "14px 14px 13px",
                  minHeight: 82,
                }}
              >
                <div
                  style={{
                    fontSize: 14,
                    lineHeight: 1.2,
                    color: mode.tone,
                    fontWeight: 590,
                  }}
                >
                  {mode.label}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    lineHeight: 1.35,
                    color: colors.fg4,
                    marginTop: 8,
                  }}
                >
                  {mode.detail}
                </div>
              </div>
            );
          })}
        </div>

        {/* Sources qui alimentent le corpus */}
        <div
          style={{
            marginTop: 18,
            borderRadius: 10,
            background: colors.tint02,
            border: `1px solid ${colors.borderSubtle}`,
            overflow: "hidden",
          }}
        >
          {SOURCE_ROWS.map((row, i) => {
            const local = frame - (68 + i * 16);
            const op = interpolate(local, [0, 18], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(...EASE),
            });
            return (
              <div
                key={row.label}
                style={{
                  opacity: op,
                  transform: `translateX(${(1 - op) * 14}px)`,
                  display: "grid",
                  gridTemplateColumns: "126px 1fr",
                  gap: 14,
                  padding: "13px 16px",
                  borderTop: i === 0 ? "none" : `1px solid ${colors.borderSubtle}`,
                }}
              >
                <span
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 11,
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                    color: colors.fg4,
                  }}
                >
                  {row.label}
                </span>
                <span style={{ fontSize: 14, color: colors.fg2 }}>
                  {row.value}
                </span>
              </div>
            );
          })}
        </div>

        <div
          style={{
            marginTop: 18,
            fontFamily: fonts.mono,
            fontSize: 12,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: colors.fg4,
          }}
        >
          Phrases prêtes à enregistrer
        </div>

        {/* Liste de phrases qui se révèle */}
        <div
          style={{
            marginTop: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {PHRASES.map((p, i) => {
            const local = frame - (124 + i * 12);
            const op = interpolate(local, [0, 16], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(...EASE),
            });
            return (
              <div
                key={i}
                style={{
                  opacity: op,
                  transform: `translateX(${(1 - op) * 16}px)`,
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  padding: "12px 16px",
                  borderRadius: 8,
                  background: colors.surface,
                  border: `1px solid ${colors.borderSubtle}`,
                }}
              >
                <span
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 12,
                    color: colors.fg4,
                    width: 28,
                  }}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span style={{ fontSize: 16, color: colors.fg2 }}>{p}</span>
              </div>
            );
          })}
        </div>
      </div>
    </Panel>
  );
};

/** Scène 3 — Étape 1. 0–390 (13s). */
export const Step1Project: React.FC = () => (
  <StepLayout
    n={1}
    title="Ajoutez vos phrases"
    description="Comme dans l'app, vous pouvez générer les phrases avec l'IA, saisir directement votre contenu, ou importer un texte français que Daandé traduit vers la langue cible. Tout reste éditable."
    durationInFrames={390}
    visual={<ProjectVisual />}
  />
);

import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { StepLayout } from "../components/StepLayout";
import { Panel } from "../components/Primitives";
import { colors, EASE, fonts } from "../theme";

const SPEAKERS = [
  {
    name: "Aïssatou Diallo",
    city: "Dakar",
    meta: "Wolof · Femme · 94% fiable",
    score: 96,
    selected: true,
  },
  {
    name: "Mamadou Seck",
    city: "Thiès",
    meta: "Wolof · Pulaar · 88% fiable",
    score: 91,
    selected: true,
  },
  {
    name: "Fatou Ndiaye",
    city: "Rufisque",
    meta: "Wolof · certifiée · 87% fiable",
    score: 84,
    selected: false,
  },
];

const SpeakerRow: React.FC<{
  speaker: (typeof SPEAKERS)[number];
  index: number;
}> = ({ speaker, index }) => {
  const frame = useCurrentFrame();
  const local = frame - (80 + index * 18);
  const reveal = interpolate(local, [0, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });
  const selected = speaker.selected && frame > 138 + index * 8;

  return (
    <div
      style={{
        opacity: reveal,
        transform: `translateX(${(1 - reveal) * 18}px)`,
        display: "grid",
        gridTemplateColumns: "28px 52px 1fr 74px",
        alignItems: "center",
        gap: 12,
        padding: "13px 14px",
        borderTop: index === 0 ? "none" : `1px solid ${colors.borderSubtle}`,
        background: selected ? "rgba(113,112,255,0.10)" : "transparent",
      }}
    >
      <div
        style={{
          width: 18,
          height: 18,
          borderRadius: 5,
          border: `1px solid ${selected ? colors.brandHi : colors.borderStrong}`,
          background: selected ? colors.brand : "transparent",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          fontSize: 12,
          fontWeight: 590,
        }}
      >
        {selected ? "✓" : ""}
      </div>

      <div style={{ position: "relative", width: 48, height: 48 }}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 999,
            background: `conic-gradient(${colors.brandHi} ${speaker.score}%, rgba(255,255,255,0.08) 0)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 5,
            borderRadius: 999,
            background: colors.bgPanel,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: colors.fg,
            fontWeight: 590,
            fontSize: 14,
          }}
        >
          {speaker.name[0]}
        </div>
      </div>

      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: 15,
            fontWeight: 590,
            color: colors.fg,
            lineHeight: 1.2,
          }}
        >
          {speaker.name}
        </div>
        <div
          style={{
            display: "flex",
            gap: 8,
            marginTop: 5,
            fontSize: 11,
            color: colors.fg4,
          }}
        >
          <span>{speaker.city}</span>
          <span>·</span>
          <span>{speaker.meta}</span>
        </div>
      </div>

      <div
        style={{
          justifySelf: "end",
          height: 28,
          padding: "0 10px",
          borderRadius: 999,
          background: colors.surface,
          border: `1px solid ${colors.borderSubtle}`,
          display: "flex",
          alignItems: "center",
          color: colors.fg2,
          fontFamily: fonts.mono,
          fontSize: 11,
        }}
      >
        {speaker.score}/100
      </div>
    </div>
  );
};

const RecruitmentVisual: React.FC = () => {
  const frame = useCurrentFrame();
  const footerReveal = interpolate(frame, [168, 196], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(...EASE),
  });

  return (
    <Panel width={820} chrome url="daande.dev/project/corpus-wolof?invite=1">
      <div style={{ display: "grid", gridTemplateColumns: "270px 1fr" }}>
        {/* Colonne projet */}
        <div
          style={{
            padding: 28,
            borderRight: `1px solid ${colors.borderSubtle}`,
            background: colors.tint02,
          }}
        >
          <div
            style={{
              fontFamily: fonts.mono,
              fontSize: 11,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: colors.fg4,
            }}
          >
            Recrutement
          </div>
          <div
            style={{
              marginTop: 12,
              fontSize: 24,
              fontWeight: 510,
              lineHeight: 1.16,
              color: colors.fg,
            }}
          >
            Corpus bancaire
            <br />
            Wolof
          </div>

          <div style={{ marginTop: 24, display: "grid", gap: 10 }}>
            {[
              ["Langue cible", "Wolof"],
              ["Rémunération", "5 000 FCFA/h"],
              ["Mode", "Sur invitation"],
            ].map(([label, value]) => (
              <div
                key={label}
                style={{
                  padding: "11px 12px",
                  borderRadius: 8,
                  background: colors.surface,
                  border: `1px solid ${colors.borderSubtle}`,
                }}
              >
                <div
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 10,
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                    color: colors.fg4,
                  }}
                >
                  {label}
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontSize: 14,
                    color: colors.fg2,
                    fontWeight: 510,
                  }}
                >
                  {value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Drawer locuteurs, proche de l'app réelle */}
        <div style={{ display: "flex", flexDirection: "column", minHeight: 520 }}>
          <div
            style={{
              padding: "18px 22px",
              borderBottom: `1px solid ${colors.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 17,
                  color: colors.fg,
                  fontWeight: 590,
                }}
              >
                Inviter des locuteurs
              </div>
              <div style={{ fontSize: 12, color: colors.fg4, marginTop: 3 }}>
                Locuteurs pré-filtrés par les critères du projet
              </div>
            </div>
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: 7,
                background: colors.surface,
                border: `1px solid ${colors.borderSubtle}`,
                color: colors.fg4,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 15,
              }}
            >
              ×
            </div>
          </div>

          <div
            style={{
              display: "flex",
              gap: 6,
              padding: "12px 22px",
              borderBottom: `1px solid ${colors.borderSubtle}`,
            }}
          >
            {["Suggérés", "Favoris", "Tous"].map((tab, i) => (
              <div
                key={tab}
                style={{
                  height: 30,
                  padding: "0 12px",
                  borderRadius: 7,
                  display: "flex",
                  alignItems: "center",
                  fontSize: 12,
                  fontWeight: 510,
                  color: i === 0 ? colors.fg : colors.fg4,
                  background: i === 0 ? colors.surface2 : "transparent",
                  border: `1px solid ${i === 0 ? colors.border : "transparent"}`,
                }}
              >
                {tab}
              </div>
            ))}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 92px",
              gap: 10,
              padding: "14px 22px",
              borderBottom: `1px solid ${colors.borderSubtle}`,
            }}
          >
            <div
              style={{
                height: 34,
                borderRadius: 8,
                background: colors.tint02,
                border: `1px solid ${colors.border}`,
                display: "flex",
                alignItems: "center",
                padding: "0 12px",
                color: colors.fg4,
                fontSize: 12,
              }}
            >
              Rechercher par nom ou ville…
            </div>
            <div
              style={{
                height: 34,
                borderRadius: 8,
                background: colors.surface,
                border: `1px solid ${colors.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: colors.fg3,
                fontSize: 12,
                fontWeight: 510,
              }}
            >
              Certifiés
            </div>
          </div>

          <div
            style={{
              padding: "10px 22px",
              borderBottom: `1px solid ${colors.borderSubtle}`,
              display: "flex",
              justifyContent: "space-between",
              color: colors.brandHi,
              fontSize: 12,
              fontWeight: 510,
            }}
          >
            <span>Sélectionner les 3 disponibles</span>
            <span style={{ color: colors.fg4, fontFamily: fonts.mono }}>2/3</span>
          </div>

          <div style={{ flex: 1 }}>
            {SPEAKERS.map((speaker, i) => (
              <SpeakerRow key={speaker.name} speaker={speaker} index={i} />
            ))}
          </div>

          <div
            style={{
              opacity: footerReveal,
              transform: `translateY(${(1 - footerReveal) * 12}px)`,
              padding: "14px 22px",
              borderTop: `1px solid ${colors.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              background: colors.bgPanel,
            }}
          >
            <div style={{ color: colors.fg4, fontSize: 12 }}>
              2 locuteurs sélectionnés
            </div>
            <div
              style={{
                height: 34,
                padding: "0 16px",
                borderRadius: 8,
                background: colors.brand,
                color: "#fff",
                display: "flex",
                alignItems: "center",
                fontSize: 13,
                fontWeight: 590,
              }}
            >
              Envoyer les invitations
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
};

/** Scène 4 — Étape 2. 0–330 (11s). */
export const Step2Session: React.FC = () => (
  <StepLayout
    n={2}
    title="Trouvez puis invitez les locuteurs"
    description="Depuis la plateforme, recherchez les locuteurs disponibles, comparez leur score de matching, sélectionnez les bons profils, puis envoyez les invitations en quelques secondes."
    durationInFrames={330}
    visual={<RecruitmentVisual />}
  />
);

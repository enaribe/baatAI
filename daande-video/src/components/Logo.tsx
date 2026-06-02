import React from "react";
import { colors, fonts } from "../theme";

interface LogoProps {
  size?: number;
  showWordmark?: boolean;
}

/**
 * Logo Daandé : bulle gradient blanc→gris avec barres knockout (waveform),
 * suivi du wordmark. Reproduit le logo de l'app.
 */
export const Logo: React.FC<LogoProps> = ({ size = 56, showWordmark = true }) => {
  const barHeights = [0.34, 0.62, 1, 0.62, 0.34];

  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.32 }}>
      <div
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.28,
          background: "linear-gradient(150deg, #ffffff 0%, #8a8f98 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: size * 0.085,
        }}
      >
        {barHeights.map((h, i) => (
          <div
            key={i}
            style={{
              width: size * 0.075,
              height: size * 0.5 * h,
              borderRadius: 999,
              background: colors.bg,
            }}
          />
        ))}
      </div>
      {showWordmark && (
        <span
          style={{
            fontFamily: fonts.sans,
            fontSize: size * 0.72,
            fontWeight: 590,
            letterSpacing: "-0.03em",
            color: colors.fg,
          }}
        >
          Daandé
        </span>
      )}
    </div>
  );
};

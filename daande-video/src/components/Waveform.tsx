import React from "react";
import { useCurrentFrame } from "remotion";
import { colors } from "../theme";

interface WaveformProps {
  bars?: number;
  width?: number;
  height?: number;
  /** 0 = silencieux (barres plates), 1 = amplitude pleine. */
  amplitude?: number;
  color?: string;
}

/**
 * Waveform animée — signature visuelle de Daandé.
 * Barres verticales en gradient, oscillation sinusoïdale pilotée par la frame.
 */
export const Waveform: React.FC<WaveformProps> = ({
  bars = 48,
  width = 640,
  height = 160,
  amplitude = 1,
  color = colors.fg,
}) => {
  const frame = useCurrentFrame();
  const gap = 6;
  const barWidth = (width - gap * (bars - 1)) / bars;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap,
        height,
        width,
      }}
    >
      {Array.from({ length: bars }).map((_, i) => {
        // Deux ondes superposées pour un mouvement organique.
        const wave =
          Math.sin(frame * 0.18 + i * 0.55) * 0.5 +
          Math.sin(frame * 0.31 + i * 0.27) * 0.5;
        const norm = (wave + 1) / 2; // 0..1
        const minH = height * 0.08;
        const h = minH + (height - minH) * norm * amplitude;
        const opacity = 0.35 + 0.65 * norm;

        return (
          <div
            key={i}
            style={{
              width: barWidth,
              height: h,
              borderRadius: 999,
              background: `linear-gradient(180deg, ${color} 0%, ${colors.fg4} 100%)`,
              opacity,
            }}
          />
        );
      })}
    </div>
  );
};

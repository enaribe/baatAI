import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { colors } from "./theme";
import { Intro } from "./scenes/Intro";
import { Problem } from "./scenes/Problem";
import { Step1Project } from "./scenes/Step1Project";
import { Step2Session } from "./scenes/Step2Session";
import { Step3Record } from "./scenes/Step3Record";
import { Step4Quality } from "./scenes/Step4Quality";
import { Step5Export } from "./scenes/Step5Export";
import { Outro } from "./scenes/Outro";

/**
 * Plan de montage de la démo Daandé (2700 frames @ 30fps = 90s).
 * Chaque scène gère ses propres fondus d'entrée/sortie, donc on
 * enchaîne avec des <Sequence> simples.
 */
const SCENES: { Comp: React.FC; duration: number }[] = [
  { Comp: Intro, duration: 180 }, //  0    – 180   intro
  { Comp: Problem, duration: 240 }, //  180  – 420   problème
  { Comp: Step1Project, duration: 390 }, //  420  – 810   étape 1
  { Comp: Step2Session, duration: 330 }, //  810  – 1140  étape 2
  { Comp: Step3Record, duration: 480 }, //  1140 – 1620  étape 3
  { Comp: Step4Quality, duration: 390 }, //  1620 – 2010  étape 4
  { Comp: Step5Export, duration: 360 }, //  2010 – 2370  étape 5
  { Comp: Outro, duration: 330 }, //  2370 – 2700  outro
];

export const DaandeDemo: React.FC = () => {
  let from = 0;

  return (
    <AbsoluteFill style={{ background: colors.bg }}>
      {SCENES.map(({ Comp, duration }, i) => {
        const seq = (
          <Sequence key={i} from={from} durationInFrames={duration}>
            <Comp />
          </Sequence>
        );
        from += duration;
        return seq;
      })}
    </AbsoluteFill>
  );
};

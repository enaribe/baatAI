import "./index.css";
import React from "react";
import { Composition } from "remotion";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { DaandeDemo } from "./Composition";
import { VIDEO } from "./theme";

// Polices du design system Daandé — chargées avant le rendu.
loadInter();
loadMono();

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="DaandeDemo"
      component={DaandeDemo}
      durationInFrames={VIDEO.durationInFrames}
      fps={VIDEO.fps}
      width={VIDEO.width}
      height={VIDEO.height}
    />
  );
};

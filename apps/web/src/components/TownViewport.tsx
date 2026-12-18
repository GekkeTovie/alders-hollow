"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { NowResponse } from "@alders-hollow/shared";
import type { CameraMode, WorldSceneExtras } from "@/lib/worldControls";
import type { QualityLevel } from "@/lib/quality";

export type { CameraMode, FocusRequest, JoystickVector, ViewerState, WorldContextMenuInfo } from "@/lib/worldControls";

const TownScene = dynamic(() => import("@/scene/TownScene"), {
  ssr: false,
  loading: () => <SceneAtmosphere label="De Hollow scherpt zich…" />,
});

type TownSceneRuntimeProps = ComponentProps<typeof TownScene> & WorldSceneExtras;

export function SceneAtmosphere({ label }: { label: string }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#070b13]" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(43,36,56,0.85),transparent_62%),radial-gradient(ellipse_at_25%_75%,rgba(255,184,76,0.12),transparent_45%),linear-gradient(180deg,#0E131F_0%,#0b1019_55%,#070b13_100%)]" />
      <div className="hollow-stars absolute inset-0 opacity-70" />
      <div className="absolute left-1/2 top-[58%] h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full bg-hollow-lantern/10 blur-3xl" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#060a11] to-transparent" />
      <div className="absolute inset-0 flex items-center justify-center">
        <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-white/35">{label}</p>
      </div>
    </div>
  );
}

export function TownViewport({
  now,
  quality,
  cameraMode,
  onCameraModeChange,
  onSelectLocation,
  onReady,
  joystick,
  focusRequest,
  selectedLocationId,
  onViewerState,
  onContextMenu,
  onInteriorInteract,
}: {
  now: NowResponse | null;
  quality?: QualityLevel;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  onSelectLocation: (locationId: string) => void;
  onReady?: () => void;
} & WorldSceneExtras) {
  if (!now) return <SceneAtmosphere label="The Hollow is waking…" />;
  const sceneProps: TownSceneRuntimeProps = {
    now,
    quality,
    cameraMode,
    onCameraModeChange,
    onSelectLocation,
    onReady,
    joystick: joystick ?? null,
    focusRequest: focusRequest ?? null,
    selectedLocationId: selectedLocationId ?? null,
    onViewerState,
    onContextMenu,
    onInteriorInteract,
  };
  return <TownScene {...sceneProps} />;
}

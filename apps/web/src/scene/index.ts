export { default as TownScene } from "./TownScene";
export type { TownSceneProps, CameraMode, ViewerState, FocusRequest, ContextMenuInfo } from "./TownScene";
export { TownCameraController } from "./CameraController";
export type { CameraWorldBounds } from "./CameraController";
export { createAlderMesh } from "./AlderMesh";
export type { AlderRig } from "./AlderMesh";
export { createTikMesh } from "./TikMesh";
export type { TikRig } from "./TikMesh";
export { createTownWorld } from "./TownWorld";
export type { TownWorldRig } from "./TownWorld";
export { collectLightAnchors, createLocationLights } from "./LocationLights";
export type { ThematicLightDef, ResolvedLightAnchor, LocationLightsRig } from "./LocationLights";
export { computeSky, PROP_OFFSET_Z } from "./WorldProps";
export type { SkyState } from "./WorldProps";
export {
  loadTrellisAssets,
  matchAssetLocation,
  parseTrellisManifest,
} from "./TrellisAssets";
export type { TrellisAssetEntry, TrellisLoadResult } from "./TrellisAssets";
export {
  ALDER_BUBBLE_HEIGHT,
  cameraRadiusLimits,
  clampBubblePosition,
  clampIslandPosition,
  clampWorldPosition,
  computeBubbleAnchor,
  findNearbyLocation,
  formatWorldClock,
  isPointWalkable,
  normalizeJoystick,
  normalizeWorldMinute,
  projectWorldToOverlay,
  worldPhase,
} from "./worldMath";
export type { OverlayProjection, WorldPhase, WorldPhaseKey, LocationPoint } from "./worldMath";
export {
  BAYER_4X4,
  applyBayerDither,
  bayer4At,
  createDitherMaterial,
  createDitherStandardMaterial,
  updateDither,
} from "./DitherMaterial";
export type { DitherOptions } from "./DitherMaterial";

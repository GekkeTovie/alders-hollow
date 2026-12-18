export { default as TownScene } from "./TownScene";
export type { TownSceneProps, CameraMode, ViewerState, FocusRequest, ContextMenuInfo } from "./TownScene";
export { TownCameraController } from "./CameraController";
export type { CameraWorldBounds } from "./CameraController";
export { createAlderMesh, resolveAlderGesture } from "./AlderMesh";
export type { AlderRig, AlderGesture } from "./AlderMesh";
export {
  ALDER_GLB_SCALE,
  ALDER_GLB_URL,
  ALDER_REQUIRED_CLIPS,
  GESTURE_TO_CLIP,
  createAlderGlbController,
  resolveAlderClip,
} from "./AlderGlb";
export type { AlderClipName, AlderClipOptions, AlderGestureName, AlderGlbController } from "./AlderGlb";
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
  loadTrellisModel,
  matchAssetLocation,
  parseTrellisManifest,
  trellisAssetUrl,
} from "./TrellisAssets";
export type { TrellisAssetEntry, TrellisLoadResult } from "./TrellisAssets";
export {
  ALDER_BUBBLE_HEIGHT,
  WORLD_CAMERA_FOV,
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
export { CAMERA_EYE_HEIGHT } from "./CameraController";
export { createColliderDebug, disposeColliderDebug } from "./ColliderDebug";
export { createWalkDebug, disposeWalkDebug, walkDebugColor } from "./WalkDebug";
export type { ColliderDebugExtras } from "./ColliderDebug";
export {
  SCENE_PALETTE,
  ITEM_CATEGORY_ENCODING,
  EFFECT_FX_ENCODING,
  categorySignal,
  createSymbolGeometry,
  createV21Material,
  effectFxPreset,
  hasFullV21Palette,
  synapseSignal,
} from "./V21Palette";
export type { EncodedSignal, EffectFxPreset, ShapeSymbol } from "./V21Palette";
export {
  ItemAssetRegistry,
  itemAssetRegistry,
  applyItemAssetReadyEvent,
  categoryEncodingTable,
  createItemPlaceholder,
  defaultItemAssetUrls,
  fitItemModel,
  loadItemModel,
  parseItemAssetReady,
  safeItemAssetUrl,
} from "./ItemAssets";
export type {
  GltfLoaderFactory,
  ItemAssetChange,
  ItemAssetListener,
  ItemAssetState,
  PlaceholderOptions,
} from "./ItemAssets";
export { createItemDisplay, toDisplayEffect, toDisplayItem } from "./ItemDisplay";
export type {
  DisplayEffectInput,
  DisplayItemInput,
  ItemDisplayOptions,
  ItemDisplayRig,
  ItemStorageSlot,
} from "./ItemDisplay";
export {
  SCENE_COLLISION_WORLD,
  SCENE_ROOMS,
  SCENE_TOWN,
  V21_PORTALS,
  canonicalLocationForScene,
  getV21Collision,
  roomDisplayName,
  v21PortalForBuilding,
  v21RoomForBuilding,
} from "./roomsV21";

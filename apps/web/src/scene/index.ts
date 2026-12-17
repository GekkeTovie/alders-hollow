export { default as TownScene } from "./TownScene";
export type { TownSceneProps, CameraMode } from "./TownScene";
export { TownCameraController } from "./CameraController";
export { createAlderMesh } from "./AlderMesh";
export type { AlderRig } from "./AlderMesh";
export { createTikMesh } from "./TikMesh";
export type { TikRig } from "./TikMesh";
export { createTownWorld, computeSky } from "./WorldProps";
export type { TownWorldRig, SkyState } from "./WorldProps";
export {
  BAYER_4X4,
  applyBayerDither,
  bayer4At,
  createDitherMaterial,
  createDitherStandardMaterial,
  updateDither,
} from "./DitherMaterial";
export type { DitherOptions } from "./DitherMaterial";

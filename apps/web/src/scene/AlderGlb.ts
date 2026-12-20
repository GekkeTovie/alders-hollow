import * as THREE from "three";
import type { NowResponse } from "@alders-hollow/shared";

/**
 * Rigged GLB for Alder (Blender export, see docs/ALDER-MODEL.md).
 * The GLB has a 14-bone skeleton and 16 named clips. The procedural owl in
 * AlderMesh.tsx stays as fallback when the model cannot load.
 */

export const ALDER_GLB_URL = "/assets/alder/alder_rigged.glb";

/** Authored GLB is ~3.72 units tall; the scene root scales 1.18, so 0.96 gives ~4.22 m. */
export const ALDER_GLB_SCALE = 0.96;

export const ALDER_REQUIRED_CLIPS = [
  "idle",
  "walk",
  "think",
  "sleep",
  "sit",
  "call",
  "stir",
  "read",
  "write",
  "play",
  "offer",
  "market",
  "lean",
  "look_around",
  "wave",
  "hop",
] as const;

export type AlderClipName = (typeof ALDER_REQUIRED_CLIPS)[number];

export type AlderGestureName = "none" | "stir" | "write" | "read" | "play" | "offer" | "market" | "lean" | "lookup";

export const GESTURE_TO_CLIP: Record<Exclude<AlderGestureName, "none">, AlderClipName> = {
  stir: "stir",
  write: "write",
  read: "read",
  play: "play",
  offer: "offer",
  market: "market",
  lean: "lean",
  lookup: "look_around",
};

export interface AlderClipOptions {
  moving?: boolean;
  gesture?: AlderGestureName;
  sitting?: boolean;
  elapsed?: number;
}

/**
 * Pure state -> clip mapping for the rigged GLB.
 * Server position always drives movement; clips have no root motion.
 */
export function resolveAlderClip(now: NowResponse, opts: AlderClipOptions = {}): AlderClipName {
  const sleeping = Boolean(now?.world?.sleeping);
  if (sleeping) return "sleep";

  const action = now?.doing?.action ?? null;
  const location = now?.doing?.location ?? now?.position?.location ?? null;
  const gesture = opts.gesture ?? "none";
  const moving = Boolean(opts.moving);
  const elapsed = Number.isFinite(opts.elapsed) ? (opts.elapsed as number) : 0;
  const speech = typeof now?.speech === "string" ? now.speech.trim() : "";
  const mood = Number.isFinite(now?.feeling?.mood) ? (now?.feeling?.mood as number) : 0;
  const rest = Number.isFinite(now?.needs?.rest) ? (now?.needs?.rest as number) : 0.15;

  if (moving && (!action || action === "walk_to" || action === "walk" || action === "roam")) return "walk";
  if (gesture !== "none") return GESTURE_TO_CLIP[gesture];
  if (opts.sitting) return "sit";
  if (action === "speak_aloud") return "call";
  if (speech.length > 0 && !sleeping) return "call";

  const idleLike = !action || action === "idle" || action === "think";
  if (idleLike) {
    // High mood: a short greeting wave every ~16 s and a happy hop every ~9 s.
    if (mood > 0.55 && speech.length === 0) {
      const slot = ((elapsed % 16) + 16) % 16;
      if (slot < 1.8) return "wave";
    }
    if (mood > 0.25 && rest < 0.55 && speech.length === 0) {
      const slot = ((elapsed % 9) + 9) % 9;
      if (slot < 0.8) return "hop";
    }
    if (!action || action === "think") return "think";
    return "idle";
  }
  if (gesture === "none" && location && (action === "walk_to" || action === "walk")) return "walk";
  return "idle";
}

export interface LoadedAlderGltf {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

export interface AlderGlbOptions {
  url?: string;
  /** Test hook: replace the dynamic GLTFLoader import. */
  load?: (url: string) => Promise<LoadedAlderGltf>;
  onReady?: (clipNames: string[]) => void;
  onError?: (error: unknown) => void;
}

export interface AlderGlbController {
  /** Anchor group added under the Alder root; hidden until the model is ready. */
  readonly group: THREE.Group;
  isLoaded(): boolean;
  currentClip(): AlderClipName | null;
  update(
    now: NowResponse,
    dt: number,
    elapsed: number,
    opts?: { moving?: boolean; gesture?: AlderGestureName; sitting?: boolean },
  ): void;
  dispose(): void;
}

async function defaultLoad(url: string): Promise<LoadedAlderGltf> {
  const mod = (await import("three/examples/jsm/loaders/GLTFLoader.js")) as unknown as {
    GLTFLoader?: new () => { loadAsync(target: string): Promise<LoadedAlderGltf> };
  };
  if (!mod.GLTFLoader) throw new Error("GLTFLoader unavailable");
  const gltf = await new mod.GLTFLoader().loadAsync(url);
  return { scene: gltf.scene, animations: gltf.animations ?? [] };
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { skeleton?: THREE.Skeleton };
    if (mesh.geometry) mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      const record = material as THREE.MeshStandardMaterial;
      const maybeMaps: Array<THREE.Texture | null | undefined> = [
        record.map,
        record.emissiveMap,
        record.normalMap,
        record.roughnessMap,
        record.metalnessMap,
        record.aoMap,
      ];
      for (const map of maybeMaps) map?.dispose();
      material.dispose();
    }
  });
}

/**
 * Loads the rigged Alder GLB into an anchor group under the Alder root and
 * drives one AnimationAction at a time from NowResponse. Failure is silent:
 * the procedural rig remains visible.
 */
export function createAlderGlbController(root: THREE.Group, options: AlderGlbOptions = {}): AlderGlbController {
  const url = options.url ?? ALDER_GLB_URL;
  const anchor = new THREE.Group();
  anchor.name = "alder-glb";
  anchor.scale.setScalar(ALDER_GLB_SCALE);
  anchor.visible = false;
  root.add(anchor);

  let disposed = false;
  let loaded = false;
  let model: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<AlderClipName, THREE.AnimationAction>();
  let activeClip: AlderClipName | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  // After wave/hop finishes, rest in idle until the greeting window closes.
  let finishedOneShot: AlderClipName | null = null;

  const canLoad =
    typeof options.load === "function" ||
    (typeof window !== "undefined" && typeof fetch === "function" && !(globalThis as { __ALDER_DISABLE_GLB__?: boolean }).__ALDER_DISABLE_GLB__);

  const playClip = (name: AlderClipName, immediate = false): void => {
    let next = actions.get(name);
    if (!next) {
      next = actions.get("idle") ?? undefined;
      if (!next) return;
      name = "idle";
    }
    if (activeClip === name && activeAction === next && next.isRunning()) return;
    // A finished one-shot (wave/hop) falls back to idle until the next window.
    const previous = activeAction;
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    if (name === "wave" || name === "hop") {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    }
    next.play();
    if (previous && previous !== next && !immediate) previous.crossFadeTo(next, 0.22, false);
    else if (previous && previous !== next) previous.stop();
    activeClip = name;
    activeAction = next;
  };

  if (canLoad) {
    const loader = options.load ?? defaultLoad;
    void loader(url)
      .then((gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          return;
        }
        const animations = Array.isArray(gltf.animations) ? gltf.animations : [];
        if (animations.length === 0) {
          options.onError?.(new Error("Alder GLB has no animations"));
          disposeObject(gltf.scene);
          return;
        }
        model = gltf.scene;
        model.name = model.name || "alder-glb-model";
        model.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.frustumCulled = false;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
          }
          // The procedural rig has its own ground shadow that follows hops; hide the GLB disc.
          if (obj.name === "ground_shadow") obj.visible = false;
        });
        anchor.add(model);
        anchor.visible = true;
        mixer = new THREE.AnimationMixer(model);
        for (const clip of animations) {
          if ((ALDER_REQUIRED_CLIPS as readonly string[]).includes(clip.name)) {
            const action = mixer.clipAction(clip);
            actions.set(clip.name as AlderClipName, action);
          }
        }
        if (!actions.has("idle")) {
          const first = animations[0]!;
          actions.set("idle", mixer.clipAction(first));
        }
        loaded = true;
        root.userData.glbLoaded = true;
        root.userData.glbClips = [...actions.keys()];
        options.onReady?.([...actions.keys()]);
        playClip("idle", true);
      })
      .catch((error) => {
        if (!disposed) options.onError?.(error);
      });
  }

  return {
    group: anchor,
    isLoaded: () => loaded,
    currentClip: () => activeClip,
    update(now, dt, elapsed, opts = {}) {
      if (!loaded || !mixer) return;
      const wanted = resolveAlderClip(now, {
        moving: opts.moving,
        gesture: opts.gesture,
        sitting: opts.sitting,
        elapsed,
      });
      // If a one-shot greeting/hop already finished, rest in idle while the window closes.
      const oneShot = wanted === "wave" || wanted === "hop";
      let target = wanted;
      if (oneShot && activeClip === wanted && activeAction && !activeAction.isRunning()) {
        finishedOneShot = wanted;
        target = "idle";
      } else if (finishedOneShot !== null) {
        if (wanted === finishedOneShot) target = "idle";
        else finishedOneShot = null;
      }
      playClip(target);
      const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
      mixer.update(step);
    },
    dispose() {
      disposed = true;
      loaded = false;
      mixer?.stopAllAction();
      actions.clear();
      if (mixer) mixer.uncacheRoot(model ?? anchor);
      mixer = null;
      activeAction = null;
      activeClip = null;
      finishedOneShot = null;
      if (model) {
        disposeObject(model);
        anchor.remove(model);
        model = null;
      }
      root.remove(anchor);
      root.userData.glbLoaded = false;
      root.userData.glbClips = undefined;
    },
  };
}

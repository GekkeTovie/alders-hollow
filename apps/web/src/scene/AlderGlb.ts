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

/** Object-afhankelijke pose (naast de actie-gesture): welk meubel bepaalt de houding. */
export type AlderPropPose = "none" | "piano" | "bookshelf" | "cauldron" | "altar" | "nest";

/** Duur van de opsta-/neerleg-overgang in seconden. */
export const ALDER_SLEEP_TRANSITION_SEC = 0.8;

/** Kiest de object-afhankelijke pose uit prop_id, interaction_action en actie. */
export function resolveAlderPropPose(now: NowResponse | null | undefined): AlderPropPose {
  const propRaw = `${now?.doing?.prop_id ?? ""} ${now?.interior?.prop_id ?? ""}`.toLowerCase();
  const action = `${now?.doing?.interaction_action ?? now?.doing?.action ?? ""}`.toLowerCase();
  if (!propRaw.trim() && !action.trim()) return "none";
  if (
    propRaw.includes("piano") ||
    action === "play_piano" ||
    action === "tune_piano" ||
    action === "sit_at_piano"
  ) {
    return "piano";
  }
  if (
    propRaw.includes("cauldron") ||
    propRaw.includes("alembic") ||
    action === "stir_cauldron" ||
    action === "mix_flasks" ||
    action === "distill_essence" ||
    action === "brew_potion"
  ) {
    return "cauldron";
  }
  if (
    propRaw.includes("altar") ||
    propRaw.includes("shrine") ||
    action === "light_candle" ||
    action === "inspect_shrine" ||
    action === "reply_to_offering"
  ) {
    return "altar";
  }
  if (propRaw.includes("nest") || action === "rest_in_nest" || action === "sit_in_silence") {
    return "nest";
  }
  if (
    propRaw.includes("bookshelf") ||
    propRaw.includes("bookcase") ||
    propRaw.includes("shelf") ||
    action === "browse_parchment" ||
    action === "browse_shelf" ||
    action === "sort_shelf" ||
    action === "browse_records" ||
    action === "browse_magazines"
  ) {
    return "bookshelf";
  }
  return "none";
}

/** Subvarianten van spelen: gewoon spelen, stemmen (één vleugel) of luisteren (hoofd gekanteld). */
export type AlderPlayVariant = "play" | "tune" | "listen";

/** Klein object dat Alder tijdens lezen/schrijven of roeren vasthoudt. */
export type AlderHeldProp = "none" | "book" | "spoon" | "vial";

/** Duur van een event-gestuurde knipoog en de minimale tijd tussen twee groeten. */
export const ALDER_WINK_SEC = 0.45;
export const ALDER_WAVE_SEC = 1.8;
export const ALDER_HOP_SEC = 0.8;
export const ALDER_EVENT_COOLDOWN_SEC = 5;

const GREETING_RE = /\b(hello|hi|hey|welcome|greetings|good\s+(morning|evening|afternoon|night)|goedemorgen|goedemiddag|goedenavond|welkom)\b/i;

/** Herkent een groet in de spraak van Alder (voor de event-gestuurde zwaai). */
export function isAlderGreeting(speech: string | null | undefined): boolean {
  return typeof speech === "string" && GREETING_RE.test(speech.trim());
}

/** Kiest de subvariant van de play-houding uit interaction_action en action. */
export function resolveAlderPlayVariant(now: NowResponse | null | undefined): AlderPlayVariant {
  const action = `${now?.doing?.interaction_action ?? ""} ${now?.doing?.action ?? ""}`.toLowerCase();
  if (action.includes("listen")) return "listen";
  if (action.includes("tune")) return "tune";
  return "play";
}

/** Kiest welk klein object in de vleugel hangt tijdens lezen/schrijven of roeren. */
export function resolveAlderHeldProp(now: NowResponse | null | undefined): AlderHeldProp {
  if (!now) return "none";
  if (now.world?.sleeping) return "none";
  const action = `${now.doing?.interaction_action ?? ""} ${now.doing?.action ?? ""}`.toLowerCase();
  if (!action.trim()) return "none";
  if (/(^|[\s_])(read|write|draw|sketch|study)(_|\s|$)/.test(action)) return "book";
  if (/(^|[\s_])(mix_flasks|mix_ink|inspect_flasks)(_|\s|$)/.test(action)) return "vial";
  if (/(^|[\s_])(stir|brew_potion|distill_essence)(_|\s|$)/.test(action)) return "spoon";
  return "none";
}

export interface AlderEventState {
  initialized: boolean;
  speech: string;
  offerings: number;
  mood: number;
  waveUntil: number;
  hopUntil: number;
  winkUntil: number;
  cooldownUntil: number;
}

export interface AlderEventFlags {
  wave: boolean;
  hop: boolean;
  wink: boolean;
  greeting: boolean;
  offering: boolean;
  moodRise: boolean;
}

export function initialAlderEventState(): AlderEventState {
  return {
    initialized: false,
    speech: "",
    offerings: 0,
    mood: 0,
    waveUntil: -1,
    hopUntil: -1,
    winkUntil: -1,
    cooldownUntil: -1,
  };
}

/**
 * Event-gestuurde expressie: zwaai/knipoog bij een nieuwe groet of een nieuwe
 * bezoeker (offerande), hop bij een groet of een duidelijke stemmingsstijging.
 * Geen tijdsloten meer; de eerste aanroep legt alleen de basislijn vast.
 */
export function stepAlderEvents(
  prev: AlderEventState | null | undefined,
  now: NowResponse | null | undefined,
  elapsed: number,
): { state: AlderEventState; flags: AlderEventFlags } {
  const t = Number.isFinite(elapsed) ? elapsed : 0;
  const base = prev ?? initialAlderEventState();
  const speech = typeof now?.speech === "string" ? now.speech.trim() : "";
  const offerings = Number.isFinite(now?.active_offering_count) ? (now?.active_offering_count as number) : 0;
  const mood = Number.isFinite(now?.feeling?.mood) ? (now?.feeling?.mood as number) : base.mood;
  const state: AlderEventState = { ...base, speech, offerings, mood };
  const flags: AlderEventFlags = { wave: false, hop: false, wink: false, greeting: false, offering: false, moodRise: false };
  if (!base.initialized) {
    state.initialized = true;
    return { state, flags };
  }
  const sleeping = Boolean(now?.world?.sleeping);
  const newGreeting = !sleeping && speech.length > 0 && speech !== base.speech && isAlderGreeting(speech);
  const newOffering = !sleeping && offerings > base.offerings;
  const moodRise = !sleeping && mood - base.mood >= 0.15;
  const cooled = t >= base.cooldownUntil;
  flags.greeting = newGreeting;
  flags.offering = newOffering;
  flags.moodRise = moodRise;
  if (cooled && (newGreeting || newOffering)) {
    state.waveUntil = t + ALDER_WAVE_SEC;
    state.winkUntil = t + ALDER_WINK_SEC;
    state.cooldownUntil = t + ALDER_EVENT_COOLDOWN_SEC;
  }
  if (cooled && (newGreeting || moodRise)) {
    state.hopUntil = t + ALDER_HOP_SEC;
    state.cooldownUntil = Math.max(state.cooldownUntil, t + ALDER_EVENT_COOLDOWN_SEC);
  }
  flags.wave = t < state.waveUntil;
  flags.hop = t < state.hopUntil;
  flags.wink = t < state.winkUntil;
  return { state, flags };
}

export interface AlderHandProps {
  readonly group: THREE.Group;
  readonly book: THREE.Group;
  readonly spoon: THREE.Group;
  readonly vial: THREE.Group;
  update(held: AlderHeldProp): void;
}

function makeRuledPageTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#efe3c4";
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = "#6b5a44";
  ctx.lineWidth = 1.5;
  for (let y = 16; y < 90; y += 11) {
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(118 - (y % 33), y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Boek/papier, roerlepel en flesje die Alder kort in de vleugel houdt. */
export function createAlderHandProps(prefix = "alder"): AlderHandProps {
  const group = new THREE.Group();
  group.name = `${prefix}-hand-props`;

  const book = new THREE.Group();
  book.name = `${prefix}-book`;
  const cover = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.07, 0.34),
    new THREE.MeshStandardMaterial({ color: "#4a2f22", roughness: 0.8 }),
  );
  cover.name = `${prefix}-book-cover`;
  const pages = new THREE.Mesh(
    new THREE.BoxGeometry(0.41, 0.055, 0.29),
    new THREE.MeshStandardMaterial({
      color: "#efe3c4",
      map: makeRuledPageTexture(),
      roughness: 0.9,
    }),
  );
  pages.name = `${prefix}-book-pages`;
  pages.position.set(0, 0.025, 0.012);
  book.add(cover, pages);
  book.position.set(0.2, 0.05, 0.22);
  book.rotation.set(-0.62, 0.12, 0.08);

  const spoon = new THREE.Group();
  spoon.name = `${prefix}-spoon`;
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, 0.52, 8),
    new THREE.MeshStandardMaterial({ color: "#8a6a44", roughness: 0.65, metalness: 0.1 }),
  );
  handle.name = `${prefix}-spoon-handle`;
  handle.rotation.z = 0.9;
  handle.position.set(0, 0, 0);
  const bowl = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 10, 8),
    new THREE.MeshStandardMaterial({ color: "#8a6a44", roughness: 0.65, metalness: 0.1 }),
  );
  bowl.name = `${prefix}-spoon-bowl`;
  bowl.scale.set(1, 0.55, 1);
  bowl.position.set(0.22, 0.16, 0);
  spoon.add(handle, bowl);
  spoon.position.set(0.28, 0.02, 0.2);

  const vial = new THREE.Group();
  vial.name = `${prefix}-vial`;
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.085, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: "#9fd4d0", roughness: 0.2, metalness: 0.05, transparent: true, opacity: 0.8 }),
  );
  glass.name = `${prefix}-vial-glass`;
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.04, 0.07, 8),
    new THREE.MeshStandardMaterial({ color: "#a8794a", roughness: 0.9 }),
  );
  cork.name = `${prefix}-vial-cork`;
  cork.position.y = 0.17;
  vial.add(glass, cork);
  vial.position.set(0.3, 0.0, 0.2);
  vial.rotation.z = -0.12;

  group.add(book, spoon, vial);
  const update = (held: AlderHeldProp): void => {
    book.visible = held === "book";
    spoon.visible = held === "spoon";
    vial.visible = held === "vial";
    group.userData.held = held;
  };
  update("none");
  return { group, book, spoon, vial, update };
}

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
  propPose?: AlderPropPose;
  playVariant?: AlderPlayVariant;
  event?: Pick<AlderEventFlags, "wave" | "hop" | "wink">;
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

  if (moving && (!action || action === "walk_to" || action === "walk" || action === "roam")) return "walk";
  if (gesture !== "none") {
    if (gesture === "play" && opts.playVariant === "listen") return "sit";
    return GESTURE_TO_CLIP[gesture];
  }
  if (opts.sitting) return "sit";
  // Event-gestuurde expressie gaat vóór de gewone spraak-clip: een groet
  // zwaait eerst en zakt daarna terug in de spraak/loophouding.
  if (opts.event?.wave) return "wave";
  if (opts.event?.hop) return "hop";
  if (action === "speak_aloud") return "call";
  if (speech.length > 0 && !sleeping) return "call";

  const idleLike = !action || action === "idle" || action === "think";
  if (idleLike) {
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
  /** Huidige opsta-/neerleg-overgang: 0 = wakker, 1 = volledig liggend. */
  sleepBlend(): number;
  /** Huidige object-afhankelijke pose. */
  propPose(): AlderPropPose;
  /** Huidig klein object in de vleugel (boek, lepel, flesje). */
  heldProp(): AlderHeldProp;
  /** Huidige play-subvariant. */
  playVariant(): AlderPlayVariant;
  /** Korte knipoog actief. */
  winking(): boolean;
  update(
    now: NowResponse,
    dt: number,
    elapsed: number,
    opts?: { moving?: boolean; gesture?: AlderGestureName; sitting?: boolean; propPose?: AlderPropPose },
  ): void;
  dispose(): void;
}

const ALDER_BONE_NAMES = [
  "root",
  "hips",
  "chest",
  "head",
  "hat",
  "beak_lower",
  "wing_L",
  "wing_R",
  "satchel",
  "tail",
  "leg_L",
  "foot_L",
  "leg_R",
  "foot_R",
] as const;

/**
 * Additieve bone-overlays bovenop de clip: dezelfde botten, maar per meubel
 * een andere houding (piano laag en wiegend, boekenkast reiken, ketel roeren,
 * altaar bukken, nest inrollen). De basisquaternion wordt elke frame hersteld,
 * zodat de offset niet opstapelt.
 */
function applyPropPoseOverlay(
  bones: Map<string, THREE.Object3D>,
  pose: AlderPropPose,
  elapsed: number,
  euler: THREE.Euler,
  quat: THREE.Quaternion,
): void {
  const rotate = (name: string, x: number, y: number, z: number): void => {
    const bone = bones.get(name);
    if (!bone) return;
    quat.setFromEuler(euler.set(x, y, z));
    bone.quaternion.multiply(quat);
  };
  switch (pose) {
    case "piano": {
      const sway = Math.sin(elapsed * 5) * 0.06;
      rotate("chest", 0.12, sway * 0.4, 0);
      rotate("head", 0.14, 0, 0);
      rotate("wing_L", -0.25, 0, -0.32 + sway);
      rotate("wing_R", -0.25, 0, 0.32 - sway);
      break;
    }
    case "bookshelf": {
      const reach = Math.sin(elapsed * 1.3) * 0.06;
      rotate("chest", -0.1, 0, 0);
      rotate("head", -0.27, 0, 0);
      rotate("wing_L", -0.95 + reach, 0, -0.32);
      rotate("wing_R", -0.95 + reach, 0, 0.32);
      break;
    }
    case "cauldron": {
      const stir = Math.sin(elapsed * 5.2) * 0.14;
      rotate("chest", 0.2, 0, 0);
      rotate("head", 0.22, 0, 0);
      rotate("wing_L", -0.45, 0, -0.2);
      rotate("wing_R", -0.45 + stir * 0.3, 0, 0.24 + stir);
      break;
    }
    case "altar": {
      rotate("chest", 0.34, 0, 0);
      rotate("head", 0.26, 0, 0);
      rotate("wing_L", -0.3, 0, -0.22);
      rotate("wing_R", -0.3, 0, 0.22);
      break;
    }
    case "nest": {
      rotate("chest", 0.42, 0, 0);
      rotate("head", 0.36, 0, 0);
      rotate("wing_L", -0.45, 0, -0.42);
      rotate("wing_R", -0.45, 0, 0.42);
      break;
    }
    default:
      break;
  }
}

/** Extra houding voor de play-subvarianten en de korte knipoog. */
function applyPlayVariantOverlay(
  bones: Map<string, THREE.Object3D>,
  variant: AlderPlayVariant,
  wink: boolean,
  elapsed: number,
  euler: THREE.Euler,
  quat: THREE.Quaternion,
): void {
  const rotate = (name: string, x: number, y: number, z: number): void => {
    const bone = bones.get(name);
    if (!bone) return;
    quat.setFromEuler(euler.set(x, y, z));
    bone.quaternion.multiply(quat);
  };
  if (variant === "tune") {
    // Eén vleugel draait aan een stemknop; de andere blijft laag en stil.
    const turn = elapsed * 4.2;
    rotate("wing_R", -0.55, -0.35 + Math.sin(turn) * 0.22, 0.4 + Math.cos(turn) * 0.16);
    rotate("wing_L", -0.2, 0.1, -0.18);
    rotate("head", 0.08, 0.12, 0.05 + Math.sin(turn * 0.5) * 0.03);
  } else if (variant === "listen") {
    // Stil zitten met gekanteld hoofd (0,25 rad) en opgerichte kuif.
    rotate("chest", -0.02, 0, 0.04);
    rotate("head", 0.04, -0.08, 0.25);
    rotate("hat", 0, 0, -0.08);
    rotate("wing_L", -0.15, 0.12, -0.28);
    rotate("wing_R", -0.15, -0.12, 0.28);
  }
  if (wink) {
    // Geen ooglidbot in de GLB: een korte hoofdkanteling + knik als knipoog.
    rotate("head", 0.04, 0.1, -0.1);
    rotate("hat", 0, 0, 0.06);
  }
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
  const handProps = createAlderHandProps("alder-glb");
  handProps.group.position.set(0.5, 2.0, 0.62);
  anchor.add(handProps.group);

  let disposed = false;
  let loaded = false;
  let model: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<AlderClipName, THREE.AnimationAction>();
  let activeClip: AlderClipName | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  // After wave/hop finishes, rest in idle until the greeting window closes.
  let finishedOneShot: AlderClipName | null = null;
  let currentPropPose: AlderPropPose = "none";
  let currentHeldProp: AlderHeldProp = "none";
  let currentPlayVariant: AlderPlayVariant = "play";
  let eventState = initialAlderEventState();
  let currentWink = false;
  let sleepBlend = 0;
  let sleepTarget = 0;
  let prevSleeping: boolean | null = null;
  const bones = new Map<string, THREE.Object3D>();
  const baseQuats = new Map<string, THREE.Quaternion>();
  const tmpEuler = new THREE.Euler();
  const tmpQuat = new THREE.Quaternion();

  const canLoad =
    typeof options.load === "function" ||
    (typeof window !== "undefined" && typeof fetch === "function" && !(globalThis as { __ALDER_DISABLE_GLB__?: boolean }).__ALDER_DISABLE_GLB__);

  const playClip = (name: AlderClipName, immediate = false, fadeSec = 0.22): void => {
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
    if (previous && previous !== next && !immediate) previous.crossFadeTo(next, Math.max(0.01, fadeSec), false);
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
        bones.clear();
        baseQuats.clear();
        model.traverse((obj) => {
          if ((ALDER_BONE_NAMES as readonly string[]).includes(obj.name) && !bones.has(obj.name)) {
            bones.set(obj.name, obj);
          }
        });
        for (const [name, bone] of bones) baseQuats.set(name, bone.quaternion.clone());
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
    sleepBlend: () => sleepBlend,
    propPose: () => currentPropPose,
    heldProp: () => currentHeldProp,
    playVariant: () => currentPlayVariant,
    winking: () => currentWink,
    update(now, dt, elapsed, opts = {}) {
      if (!loaded || !mixer) return;
      const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
      const sleeping = Boolean(now?.world?.sleeping);
      if (prevSleeping === null) {
        prevSleeping = sleeping;
        sleepTarget = sleeping ? 1 : 0;
        sleepBlend = sleepTarget;
      } else if (sleeping !== prevSleeping) {
        prevSleeping = sleeping;
        sleepTarget = sleeping ? 1 : 0;
      }
      // Getimede overgang (0,8 s): van wakker naar liggend en terug.
      if (sleepBlend !== sleepTarget) {
        const stepMix = step / ALDER_SLEEP_TRANSITION_SEC;
        sleepBlend = sleepTarget > sleepBlend
          ? Math.min(sleepTarget, sleepBlend + stepMix)
          : Math.max(sleepTarget, sleepBlend - stepMix);
      }
      const sleepChanging = sleepBlend !== sleepTarget;
      anchor.rotation.x = 0.3 * sleepBlend;
      anchor.position.y = -0.04 * sleepBlend;

      const events = stepAlderEvents(eventState, now, elapsed);
      eventState = events.state;
      currentWink = events.flags.wink;
      currentPlayVariant = sleeping ? "play" : resolveAlderPlayVariant(now);
      currentHeldProp = sleeping ? "none" : resolveAlderHeldProp(now);
      handProps.update(currentHeldProp);
      const wanted = resolveAlderClip(now, {
        moving: opts.moving,
        gesture: opts.gesture,
        sitting: opts.sitting,
        elapsed,
        playVariant: currentPlayVariant,
        event: events.flags,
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
      // Bij slapen/wakker worden duurt de crossfade 0,8 s in plaats van 0,22 s.
      playClip(target, false, sleepChanging || (sleepTarget !== sleepBlend) ? ALDER_SLEEP_TRANSITION_SEC : 0.22);
      for (const [name, bone] of bones) {
        const base = baseQuats.get(name);
        if (base) bone.quaternion.copy(base);
      }
      mixer.update(step);
      currentPropPose = opts.propPose ?? (sleeping ? "none" : resolveAlderPropPose(now));
      applyPropPoseOverlay(bones, currentPropPose, elapsed, tmpEuler, tmpQuat);
      if (!sleeping && opts.gesture === "play") {
        applyPlayVariantOverlay(bones, currentPlayVariant, currentWink, elapsed, tmpEuler, tmpQuat);
      } else if (currentWink) {
        applyPlayVariantOverlay(bones, "play", true, elapsed, tmpEuler, tmpQuat);
      }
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
      currentPropPose = "none";
      currentHeldProp = "none";
      currentPlayVariant = "play";
      eventState = initialAlderEventState();
      currentWink = false;
      handProps.update("none");
      disposeObject(handProps.group);
      anchor.remove(handProps.group);
      sleepBlend = 0;
      sleepTarget = 0;
      prevSleeping = null;
      bones.clear();
      baseQuats.clear();
      anchor.rotation.x = 0;
      anchor.position.y = 0;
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

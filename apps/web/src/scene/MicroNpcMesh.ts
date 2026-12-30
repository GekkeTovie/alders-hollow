import * as THREE from "three";
import type { MicroNpcView } from "@alders-hollow/shared";

export interface MicroNpcRig {
  group: THREE.Group;
  update(npcs: MicroNpcView[], dt: number, elapsed: number): void;
  dispose(): void;
}

interface Entry {
  root: THREE.Group;
  visual: THREE.Group;
  wings: THREE.Object3D[];
  label: THREE.Sprite;
  canvas: HTMLCanvasElement | null;
  texture: THREE.CanvasTexture | null;
  text: string;
  yaw: number;
  placed: boolean;
}

const dampFactor = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * Math.max(0, dt));

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * dampFactor(lambda, dt);
}

function makeLabel(): { sprite: THREE.Sprite; canvas: HTMLCanvasElement | null; texture: THREE.CanvasTexture | null } {
  if (typeof document === "undefined") {
    const material = new THREE.SpriteMaterial({ transparent: true, opacity: 0 });
    return { sprite: new THREE.Sprite(material), canvas: null, texture: null };
  }
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.8, 0.52, 1);
  sprite.visible = false;
  return { sprite, canvas, texture };
}

function drawLabel(entry: Entry, text: string): void {
  const ctx = entry.canvas?.getContext("2d");
  if (!ctx || !entry.canvas || !entry.texture) return;
  const canvas = entry.canvas;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = "600 24px system-ui, sans-serif";
  // Simple two-line wrap so a long neutral line stays readable above the critter.
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > 480 && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 2);
  const height = shown.length * 30 + 20;
  const top = (canvas.height - height) / 2;
  ctx.fillStyle = "rgba(8, 13, 22, 0.78)";
  ctx.beginPath();
  ctx.roundRect(8, top, 496, height, 16);
  ctx.fill();
  ctx.fillStyle = "#f2e8cf";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  shown.forEach((row, index) => {
    ctx.fillText(row, 256, top + 10 + 15 + index * 30);
  });
  entry.texture.needsUpdate = true;
  entry.label.visible = true;
}

function buildSnail(color: string): { visual: THREE.Group; wings: THREE.Object3D[]; labelY: number } {
  const visual = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({ color, roughness: 0.65, flatShading: true });
  const bodyMat = new THREE.MeshStandardMaterial({ color: "#6B5A48", roughness: 0.8, flatShading: true });
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), shellMat);
  shell.position.set(0, 0.13, -0.03);
  shell.scale.set(1, 0.92, 1);
  shell.rotation.z = 0.25;
  visual.add(shell);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), bodyMat);
  body.position.set(0, 0.05, 0.08);
  body.scale.set(0.85, 0.5, 2.0);
  visual.add(body);
  const feelers: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const feeler = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 5), bodyMat);
    feeler.position.set(side * 0.03, 0.15, 0.2);
    feeler.rotation.x = 0.5;
    feeler.rotation.z = -side * 0.25;
    visual.add(feeler);
    feelers.push(feeler);
  }
  return { visual, wings: feelers, labelY: 0.55 };
}

function buildMoth(color: string): { visual: THREE.Group; wings: THREE.Object3D[]; labelY: number } {
  const visual = new THREE.Group();
  const wingMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.7,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const bodyMat = new THREE.MeshStandardMaterial({ color: "#5A4E40", roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.09, 6), bodyMat);
  body.rotation.x = Math.PI / 2;
  visual.add(body);
  const wings: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.012, 0, 0);
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.09), wingMat);
    wing.position.x = side * 0.06;
    wing.rotation.x = -Math.PI / 2;
    pivot.add(wing);
    visual.add(pivot);
    wings.push(pivot);
  }
  return { visual, wings, labelY: 0.45 };
}

/** Small original ambient critters: a garden snail and a lantern moth. */
export function createMicroNpcRig(): MicroNpcRig {
  const group = new THREE.Group();
  group.name = "MicroNpcs";
  const entries = new Map<string, Entry>();

  const ensureEntry = (npc: MicroNpcView): Entry => {
    const existing = entries.get(npc.id);
    if (existing) return existing;
    const root = new THREE.Group();
    root.name = `micro-npc:${npc.id}`;
    const built = npc.kind === "moth" ? buildMoth(npc.color) : buildSnail(npc.color);
    built.visual.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    root.add(built.visual);
    const label = makeLabel();
    label.sprite.position.set(0, built.labelY, 0);
    root.add(label.sprite);
    group.add(root);
    const entry: Entry = {
      root,
      visual: built.visual,
      wings: built.wings,
      label: label.sprite,
      canvas: label.canvas,
      texture: label.texture,
      text: "",
      yaw: npc.yaw,
      placed: false,
    };
    entries.set(npc.id, entry);
    return entry;
  };

  return {
    group,
    update(npcs, dt, elapsed) {
      for (const npc of npcs) {
        const entry = ensureEntry(npc);
        const k = entry.placed ? dampFactor(7, dt) : 1;
        entry.root.position.x += (npc.x - entry.root.position.x) * k;
        entry.root.position.y += (npc.y - entry.root.position.y) * k;
        entry.root.position.z += (npc.z - entry.root.position.z) * k;
        entry.yaw = entry.placed ? dampAngle(entry.yaw, npc.yaw, 6, dt) : npc.yaw;
        entry.placed = true;
        entry.root.rotation.y = entry.yaw;
        if (npc.kind === "moth") {
          entry.visual.position.y = Math.sin(elapsed * 3.2 + npc.z) * 0.045;
          const flutter = 0.35 + Math.sin(elapsed * 32 + npc.x) * 0.5;
          entry.wings.forEach((wing, index) => {
            wing.rotation.z = (index === 0 ? 1 : -1) * flutter;
          });
        } else {
          // Snail feelers sway a little; a reaction lifts them.
          const lift = npc.reaction ? 0.35 : 0;
          entry.wings.forEach((feeler, index) => {
            const side = index === 0 ? -1 : 1;
            feeler.rotation.x = 0.5 - lift + Math.sin(elapsed * 1.4 + index) * 0.05;
            feeler.rotation.z = -side * 0.25;
          });
        }
        const text = npc.reaction ?? "";
        if (text !== entry.text) {
          entry.text = text;
          if (text) drawLabel(entry, text);
          else entry.label.visible = false;
        }
      }
    },
    dispose() {
      for (const entry of entries.values()) {
        entry.texture?.dispose();
        entry.label.material.dispose();
        entry.root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const material of materials) material.dispose();
        });
      }
      entries.clear();
      group.clear();
    },
  };
}

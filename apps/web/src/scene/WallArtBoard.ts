import * as THREE from "three";
import type { DrawingContent, DrawingShape } from "@alders-hollow/shared";
import { WALL_ART_CAPACITY, wallArtSlotPose, type WallArtItem } from "@/lib/wallArt";

export interface WallArtBoard {
  group: THREE.Group;
  setArtifacts(items: WallArtItem[]): void;
  dispose(): void;
}

const TEXTURE_SIZE = 256;

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function cssColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const clean = value.trim().slice(0, 48);
  if (!clean) return fallback;
  if (clean.includes("url(") || clean.includes(";")) return fallback;
  return /^[#(),.%\sa-zA-Z0-9-]+$/.test(clean) ? clean : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Draw one safe vector shape of a drawing on a 2D canvas. */
function drawShape(ctx: CanvasRenderingContext2D, shape: DrawingShape, scale: number): void {
  const shared = shape as {
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    opacity?: number;
  };
  const fill = shared.fill ? cssColor(shared.fill, "transparent") : null;
  const stroke = shared.stroke ? cssColor(shared.stroke, "transparent") : null;
  const lineWidth = Math.max(0.5, num(shared.strokeWidth, shape.kind === "line" ? 2 : 1) * scale);
  ctx.save();
  ctx.globalAlpha = shared.opacity === undefined ? 1 : clamp(num(shared.opacity, 1));
  switch (shape.kind) {
    case "circle": {
      ctx.beginPath();
      ctx.arc(num(shape.cx, 320) * scale, num(shape.cy, 320) * scale, Math.max(0, num(shape.r, 10) * scale), 0, Math.PI * 2);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
      break;
    }
    case "rect": {
      const x = num(shape.x) * scale;
      const y = num(shape.y) * scale;
      const w = Math.max(0, num(shape.width, 10) * scale);
      const h = Math.max(0, num(shape.height, 10) * scale);
      const rotate = (num(shape.rotate) * Math.PI) / 180;
      if (rotate) {
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate(rotate);
        ctx.translate(-(x + w / 2), -(y + h / 2));
      }
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w, h);
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.strokeRect(x, y, w, h);
      }
      break;
    }
    case "line": {
      ctx.beginPath();
      ctx.moveTo(num(shape.x1) * scale, num(shape.y1) * scale);
      ctx.lineTo(num(shape.x2) * scale, num(shape.y2) * scale);
      ctx.strokeStyle = cssColor(shape.stroke, "#FFB84C");
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.stroke();
      break;
    }
    case "polygon": {
      const points = String(shape.points ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (points.length < 6) break;
      ctx.beginPath();
      for (let i = 0; i + 1 < points.length; i += 2) {
        const px = points[i]! * scale;
        const py = points[i + 1]! * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
      break;
    }
    case "path": {
      if (typeof Path2D === "undefined") break;
      const d = String(shape.d ?? "").trim().slice(0, 6000);
      if (!/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(d)) break;
      ctx.scale(scale, scale);
      const path = new Path2D(d);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(path);
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(0.5, num(shared.strokeWidth, 1));
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke(path);
      }
      break;
    }
    case "text": {
      ctx.fillStyle = cssColor(shape.fill, "#E8D9B8");
      const size = Math.max(6, Math.min(96, num(shape.size, 16))) * scale;
      ctx.font = `${size}px Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(shape.text ?? "").slice(0, 140), num(shape.x, 320) * scale, num(shape.y, 320) * scale);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function makeDrawingTexture(content: DrawingContent): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = cssColor(content.background, "#0E131F");
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const sourceW = Math.max(64, Math.min(2400, num(content.width, 640)));
  const sourceH = Math.max(64, Math.min(2400, num(content.height, 640)));
  const scale = Math.min(TEXTURE_SIZE / sourceW, TEXTURE_SIZE / sourceH);
  ctx.save();
  ctx.translate((TEXTURE_SIZE - sourceW * scale) / 2, (TEXTURE_SIZE - sourceH * scale) / 2);
  const shapes = Array.isArray(content.shapes) ? content.shapes.slice(0, 500) : [];
  for (const shape of shapes) {
    try {
      drawShape(ctx, shape, scale);
    } catch {
      // Skip one malformed shape; the rest of the drawing still hangs.
    }
  }
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Physical art wall for The Ruins: every drawing with a wall slot hangs as a
 * small framed canvas. New drawings appear here automatically (no LLM call).
 */
export function createWallArtBoard(): WallArtBoard {
  const group = new THREE.Group();
  group.name = "archive:art-wall";
  const root = new THREE.Group();
  group.add(root);
  const frameMaterial = new THREE.MeshStandardMaterial({
    color: "#8A5A32",
    roughness: 0.7,
    metalness: 0.15,
  });
  const matteMaterial = new THREE.MeshStandardMaterial({ color: "#D9CBA8", roughness: 0.9 });
  let owned: Array<{ dispose(): void }> = [];

  const clear = (): void => {
    for (const child of [...root.children]) root.remove(child);
    for (const resource of owned) resource.dispose();
    owned = [];
  };

  const setArtifacts = (items: WallArtItem[]): void => {
    clear();
    const used = new Set<number>();
    for (const item of items.slice(0, WALL_ART_CAPACITY)) {
      if (used.has(item.slot)) continue;
      const pose = wallArtSlotPose(item.slot);
      if (!pose) continue;
      used.add(item.slot);
      const holder = new THREE.Group();
      holder.position.set(pose.x, pose.y, pose.z);
      holder.rotation.y = pose.rotationY;
      holder.userData = { slot: item.slot, artifactId: item.artifact_id, title: item.title };
      // 2 cm border stays inside the 5 cm row pitch, so frames never touch.
      const frameGeometry = new THREE.BoxGeometry(pose.width + 0.04, pose.height + 0.04, 0.05);
      const frame = new THREE.Mesh(frameGeometry, frameMaterial);
      holder.add(frame);
      owned.push(frameGeometry);
      const planeGeometry = new THREE.PlaneGeometry(pose.width, pose.height);
      const texture = makeDrawingTexture(item.drawing);
      if (texture) {
        const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
        const plane = new THREE.Mesh(planeGeometry, material);
        plane.position.z = 0.028;
        holder.add(plane);
        owned.push(planeGeometry, material, texture);
      } else {
        const plane = new THREE.Mesh(planeGeometry, matteMaterial);
        plane.position.z = 0.028;
        holder.add(plane);
        owned.push(planeGeometry);
      }
      root.add(holder);
    }
  };

  const dispose = (): void => {
    clear();
    frameMaterial.dispose();
    matteMaterial.dispose();
    group.clear();
  };

  return { group, setArtifacts, dispose };
}

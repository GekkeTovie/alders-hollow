import * as THREE from "three";
import type { DoorwayPortal, InteriorRoomDef } from "@alders-hollow/shared";
import { SCENE_PALETTE } from "./V21Palette";

/**
 * Zichtbare deur-/portaalaanduiding bij elk interieurgebouw: houten deurpost,
 * latei, drempel, warme deurgloed, lantaarns en een uithangbord met de naam van
 * het interieur. Staat altijd voor het gebouw (ook als de TRELLIS-GLB de
 * procedurele buitenschil vervangt), zodat je van buiten ziet dat je naar
 * binnen kunt. De prompt zelf ("Enter ... [E]") hoort in de HUD.
 */

export interface DoorMarker {
  portalId: string;
  buildingId: string;
  roomId: string;
  name: string;
  /** Buitenpunt waar de speler/Alder de deur binnenstapt (wereldcoördinaten). */
  x: number;
  z: number;
  /** Straal waarbinnen de Enter-prompt verschijnt. */
  promptRadius: number;
}

export interface DoorMarkerRig {
  group: THREE.Group;
  markers: DoorMarker[];
  /** Werkt de deurgloed en de "Alder is binnen"-ring bij. */
  update(elapsed: number, alderRoomId?: string | null): void;
  /** Opens or closes door markers from world_props_state (buildingId -> open). */
  setOpenState(openByBuilding: Record<string, boolean>): void;
  dispose(): void;
}

function makeSignTexture(name: string, accent: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#1A1410";
  ctx.fillRect(0, 0, 512, 144);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 492, 124);
  ctx.strokeStyle = "rgba(232, 217, 184, 0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 472, 104);
  ctx.fillStyle = "#F6ECD7";
  ctx.font = "600 44px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = name.length > 22 ? `${name.slice(0, 21)}…` : name;
  ctx.fillText(label, 256, 62);
  ctx.fillStyle = accent;
  ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("WALK IN  ·  E", 256, 106);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255, 214, 150, 0.95)");
  grad.addColorStop(0.32, "rgba(255, 184, 76, 0.5)");
  grad.addColorStop(1, "rgba(255, 184, 76, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function createDoorMarkers(
  portals: DoorwayPortal[],
  rooms: Record<string, InteriorRoomDef>,
): DoorMarkerRig {
  const group = new THREE.Group();
  group.name = "door-markers";
  const markers: DoorMarker[] = [];
  const glowTexture = makeGlowTexture();
  const disposables: Array<{ dispose(): void }> = [];

  const wood = new THREE.MeshStandardMaterial({ color: "#4C3528", roughness: 0.82, metalness: 0.05 });
  const woodDark = new THREE.MeshStandardMaterial({ color: "#31231A", roughness: 0.86, metalness: 0.04 });
  const stone = new THREE.MeshStandardMaterial({ color: "#4B4E55", roughness: 0.92, metalness: 0.04 });
  const brass = new THREE.MeshStandardMaterial({
    color: SCENE_PALETTE.copper,
    roughness: 0.42,
    metalness: 0.55,
    emissive: new THREE.Color(SCENE_PALETTE.copper),
    emissiveIntensity: 0.18,
  });
  disposables.push(wood, woodDark, stone, brass);

  for (const portal of portals) {
    const room = rooms[portal.building_id] ?? rooms[portal.room_id];
    if (!room) continue;
    const markerGroup = new THREE.Group();
    markerGroup.name = `door-marker:${portal.building_id}`;
    markerGroup.userData = {
      portalId: portal.id,
      buildingId: portal.building_id,
      roomId: portal.room_id,
      glowMat: null as THREE.MeshBasicMaterial | null,
      ring: null as THREE.Mesh | null,
      baseGlow: 0.26,
    };

    // De buitenpunt ligt 0,95 m voor de gevel; de muur/deuropening staat daarachter.
    const outsideX = portal.exterior.x;
    const outsideZ = portal.exterior.z;
    const wallZ = outsideZ - 0.95;
    const doorX = outsideX;
    const doorWidth = Math.max(1.4, portal.door.width);
    const doorHeight = portal.door.height ?? 2.25;
    const accent = room.ambience?.light_color ?? SCENE_PALETTE.amber;
    const accentColor = new THREE.Color(accent);

    // Deurdrempel en opstapje.
    box(markerGroup, doorWidth + 0.9, 0.12, 1.0, stone, doorX, 0.06, wallZ + 0.5);
    box(markerGroup, doorWidth + 0.3, 0.06, 0.34, woodDark, doorX, 0.15, wallZ + 0.16);

    // Deurposten, latei en kapiteelblokken.
    for (const side of [-1, 1]) {
      const px = doorX + side * (doorWidth / 2 + 0.14);
      box(markerGroup, 0.2, doorHeight + 0.24, 0.42, wood, px, (doorHeight + 0.24) / 2, wallZ + 0.1);
      box(markerGroup, 0.34, 0.16, 0.52, woodDark, px, 0.2, wallZ + 0.12);
      box(markerGroup, 0.32, 0.18, 0.5, woodDark, px, doorHeight + 0.2, wallZ + 0.12);
      box(markerGroup, 0.16, 0.26, 0.34, brass, px, doorHeight - 0.18, wallZ + 0.3);
      // Kleine lantaarn naast de post.
      const lampX = doorX + side * (doorWidth / 2 + 0.5);
      box(markerGroup, 0.06, 0.1, 0.16, woodDark, lampX, 2.12, wallZ + 0.2);
      const lampMat = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accentColor,
        emissiveIntensity: 1.5,
        roughness: 0.35,
        metalness: 0.1,
      });
      disposables.push(lampMat);
      box(markerGroup, 0.18, 0.26, 0.18, lampMat, lampX, 1.94, wallZ + 0.24);
      box(markerGroup, 0.24, 0.06, 0.24, woodDark, lampX, 2.1, wallZ + 0.24);
      if (glowTexture) {
        const spriteMat = new THREE.SpriteMaterial({
          map: glowTexture,
          color: accentColor,
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        disposables.push(spriteMat);
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(lampX, 1.95, wallZ + 0.34);
        sprite.scale.set(1.3, 1.3, 1);
        markerGroup.add(sprite);
      }
    }
    box(markerGroup, doorWidth + 0.62, 0.2, 0.46, wood, doorX, doorHeight + 0.2, wallZ + 0.1);

    // Warme deuropening met een zachte gloed die ademt.
    const openingMat = new THREE.MeshBasicMaterial({ color: "#120E0B" });
    disposables.push(openingMat);
    box(markerGroup, doorWidth - 0.08, doorHeight - 0.08, 0.06, openingMat, doorX, doorHeight / 2, wallZ + 0.06);
    const glowMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(glowMat);
    const glow = box(markerGroup, doorWidth - 0.18, doorHeight - 0.22, 0.04, glowMat, doorX, doorHeight / 2, wallZ + 0.12);
    glow.renderOrder = 2;

    // "Alder is binnen"-ring op de drempel.
    const ringMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(ringMat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(doorX, 0.15, wallZ + 0.38);
    ring.visible = false;
    markerGroup.add(ring);

    // Uithangbord boven de latei.
    const name = (room as unknown as { name?: string }).name ?? room.name_nl ?? room.building_id;
    const signTexture = makeSignTexture(name, accent);
    if (signTexture) disposables.push(signTexture);
    const signMat = new THREE.MeshBasicMaterial({
      ...(signTexture ? { map: signTexture } : {}),
      color: signTexture ? "#ffffff" : "#E8D9B8",
    });
    disposables.push(signMat);
    const sign = box(
      markerGroup,
      Math.min(3.1, Math.max(2.3, doorWidth + 1.3)),
      0.68,
      0.08,
      signMat,
      doorX,
      doorHeight + 0.82,
      wallZ + 0.26,
    );
    sign.name = `door-sign:${portal.building_id}`;
    box(markerGroup, 0.06, 0.5, 0.06, woodDark, doorX - 0.9, doorHeight + 0.46, wallZ + 0.2);
    box(markerGroup, 0.06, 0.5, 0.06, woodDark, doorX + 0.9, doorHeight + 0.46, wallZ + 0.2);

    markerGroup.userData.glowMat = glowMat;
    markerGroup.userData.ring = ring;
    group.add(markerGroup);
    markers.push({
      portalId: portal.id,
      buildingId: portal.building_id,
      roomId: portal.room_id,
      name,
      x: outsideX,
      z: outsideZ,
      promptRadius: 4.2,
    });
  }

  const openByBuilding = new Map<string, boolean>();
  const setOpenState = (next: Record<string, boolean>): void => {
    openByBuilding.clear();
    for (const [buildingId, open] of Object.entries(next)) {
      if (open) openByBuilding.set(buildingId, true);
    }
  };

  const update = (elapsed: number, alderRoomId?: string | null): void => {
    for (let i = 0; i < group.children.length; i += 1) {
      const child = group.children[i]!;
      const glowMat = child.userData?.glowMat as THREE.MeshBasicMaterial | null | undefined;
      const ring = child.userData?.ring as THREE.Mesh | null | undefined;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 1.8 + i * 1.3);
      const buildingId = typeof child.userData?.buildingId === "string" ? child.userData.buildingId : "";
      const open = openByBuilding.has(buildingId);
      if (glowMat) glowMat.opacity = (open ? 0.55 : 0) + ((child.userData.baseGlow as number) ?? 0.26) + pulse * 0.14;
      if (ring) {
        const inside =
          Boolean(alderRoomId) &&
          (child.userData?.roomId === alderRoomId || child.userData?.buildingId === alderRoomId);
        ring.visible = inside;
        if (inside) ring.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.08);
      }
    }
  };

  const dispose = (): void => {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    for (const item of disposables) item.dispose();
    if (glowTexture) glowTexture.dispose();
    group.clear();
  };

  return { group, markers, update, setOpenState, dispose };
}

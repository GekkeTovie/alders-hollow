import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayout from "../../server/config/town-layout.json";
import type { TownLayout } from "@alders-hollow/shared";
import { buildInteriorExterior, createCtx, PROP_OFFSET_Z } from "../src/scene/WorldProps";
import { createPropPlaceholder } from "../src/scene/InteriorWorld";
import { INTERIORS_BY_BUILDING } from "../src/lib/interiorsConfig";

const town = townLayout as unknown as TownLayout;
type InteriorBuildingId = "roost" | "atelier" | "terminal" | "archive" | "watchtower";
const ctx = createCtx(town.palette, 6, null);
const styles: Record<string, { wall: string; trim: string; roof: string; glow: string; propStyle: string }> = {
  roost: { wall: "#4B4D53", trim: "#5F6168", roof: "#2C2E43", glow: "#FFC66B", propStyle: "small_stone_tower_with_warm_window" },
  atelier: { wall: "#887966", trim: "#4C3528", roof: "#353640", glow: "#7FD6C0", propStyle: "timber_workshop_with_easel" },
  terminal: { wall: "#3B3C46", trim: "#24262C", roof: "#2A2B34", glow: "#5CE28D", propStyle: "retro_crt_booth_with_green_glow" },
  archive: { wall: "#3A2B23", trim: "#5C4333", roof: "#2C2E43", glow: "#FFC66B", propStyle: "archive_bookshelf_cabinet" },
  watchtower: { wall: "#5A4130", trim: "#73553A", roof: "#2C2E43", glow: "#FFD489", propStyle: "wooden_watchtower" },
};

describe("buitenschaal van interieurgebouwen", () => {
  it("volgt room_bounds en zet de zuiddeur op locatie.z - 1,35", () => {
    for (const [buildingId, style] of Object.entries(styles)) {
      const room = INTERIORS_BY_BUILDING[buildingId]!;
      const location = town.locations.find((loc) => loc.id === buildingId)!;
      const group = buildInteriorExterior(ctx, { buildingId: buildingId as InteriorBuildingId, ...style });
      const exterior = group.userData.exterior as {
        width: number;
        depth: number;
        door: { x: number; z: number; width: number; height: number };
      };
      expect(exterior.width).toBeCloseTo(room.room_bounds.maxX - room.room_bounds.minX, 8);
      expect(exterior.depth).toBeCloseTo(room.room_bounds.maxZ - room.room_bounds.minZ, 8);
      expect(exterior.door.width).toBe(room.door!.width);
      expect(exterior.door.height).toBe(room.door!.height);
      const worldDoorZ = location.position.z + PROP_OFFSET_Z[style.propStyle]! + exterior.door.z;
      expect(worldDoorZ).toBeCloseTo(location.position.z - 1.35, 8);
    }
  });
});

describe("interieurplaceholders", () => {
  it.each(["roost_rug", "roost_chair", "roost_nest", "atelier_stool", "archive_armchair"])(
    "past %s binnen de colliderafmetingen",
    (propId) => {
      const room = Object.values(INTERIORS_BY_BUILDING).find((candidate) => candidate.props.some((prop) => prop.id === propId))!;
      const prop = room.props.find((candidate) => candidate.id === propId)!;
      const group = createPropPlaceholder(prop);
      group.updateMatrixWorld(true);
      const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
      const radius = prop.collider?.radius ?? 0.4;
      const width = prop.collider?.width ?? radius * 2;
      const depth = prop.collider?.depth ?? radius * 2;
      const height = prop.collider?.height ?? 1;
      expect(size.x).toBeLessThanOrEqual(width + 0.08);
      expect(size.z).toBeLessThanOrEqual(depth + 0.08);
      expect(size.y).toBeLessThanOrEqual(height + 0.08);
    },
  );
});

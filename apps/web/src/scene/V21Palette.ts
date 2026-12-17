import * as THREE from "three";
import {
  V21_PALETTE,
  V21_PALETTE_HEXES,
  V21_SYNAPSE_ENCODING,
  type ItemCategory,
  type SynapseMode,
} from "@alders-hollow/shared";
import { createDitherStandardMaterial, type DitherOptions } from "./DitherMaterial";

/**
 * Alder's Hollow v2.1 — colorblind-safe, double-encoded scene palette.
 * Color is never the only signal: every category/effect also carries a
 * distinct shape, symbol or line pattern (see Bible 5.2 and 6.1).
 */

export const SCENE_PALETTE = {
  ...V21_PALETTE,
  nightSky: V21_PALETTE.midnight,
  lanternGlow: "#FFB84C",
  lampLight: "#FFC66B",
  coolCrystal: "#38BDF8",
} as const;

export type ShapeSymbol = "leaf" | "cup" | "flask" | "gear" | "feather" | "mote" | "drop" | "cloud" | "star" | "ring";

export interface EncodedSignal {
  color: string;
  /** Secondary non-color channel: shape of the 3D marker/sprite. */
  symbol: ShapeSymbol;
  /** Secondary non-color channel for lines: solid / double / dashed. */
  pattern: "solid" | "double" | "dashed";
  label: string;
}

/** Item categories: five distinct palette colors plus five distinct symbols. */
export const ITEM_CATEGORY_ENCODING: Record<ItemCategory, EncodedSignal> = {
  ingredient: { color: V21_PALETTE.cyan, symbol: "leaf", pattern: "solid", label: "Ingredient" },
  food_drink: { color: V21_PALETTE.amber, symbol: "cup", pattern: "solid", label: "Food / drink" },
  potion_concoction: { color: V21_PALETTE.violet, symbol: "flask", pattern: "double", label: "Potion" },
  crafted_item: { color: V21_PALETTE.copper, symbol: "gear", pattern: "solid", label: "Crafted" },
  trinket_gift: { color: V21_PALETTE.slate, symbol: "feather", pattern: "dashed", label: "Trinket" },
};

/** Active potion/food aura presets: distinct colors, shapes and motion. */
export interface EffectFxPreset {
  color: string;
  symbol: ShapeSymbol;
  pattern: "solid" | "double" | "dashed";
  label: string;
  count: number;
  size: number;
  rise: number;
}

export const EFFECT_FX_ENCODING: Record<string, EffectFxPreset> = {
  warm_amber_motes: { color: V21_PALETTE.amber, symbol: "mote", pattern: "solid", label: "Warm amber motes", count: 18, size: 0.07, rise: 0.35 },
  sleepy_steam: { color: V21_PALETTE.slate, symbol: "cloud", pattern: "dashed", label: "Sleepy steam", count: 12, size: 0.16, rise: 0.5 },
  soot_cloud: { color: V21_PALETTE.obsidian, symbol: "cloud", pattern: "solid", label: "Soot cloud", count: 14, size: 0.18, rise: 0.2 },
  hiccup_mist: { color: V21_PALETTE.cyan, symbol: "drop", pattern: "double", label: "Hiccup mist", count: 12, size: 0.11, rise: 0.6 },
  sparkle: { color: V21_PALETTE.cyan, symbol: "star", pattern: "double", label: "Sparkle", count: 16, size: 0.08, rise: 0.4 },
  none: { color: V21_PALETTE.slate, symbol: "ring", pattern: "solid", label: "No aura", count: 0, size: 0.05, rise: 0 },
};

export function effectFxPreset(visualFx: string | null | undefined): EffectFxPreset {
  if (!visualFx) return EFFECT_FX_ENCODING.none!;
  return EFFECT_FX_ENCODING[visualFx] ?? EFFECT_FX_ENCODING.sparkle!;
}

export function categorySignal(category: string | null | undefined): EncodedSignal {
  if (category && category in ITEM_CATEGORY_ENCODING) {
    return ITEM_CATEGORY_ENCODING[category as ItemCategory];
  }
  return { color: V21_PALETTE.slate, symbol: "mote", pattern: "solid", label: "Item" };
}

/** Synapse / status encoding used by debug overlays and HUD hooks. */
export function synapseSignal(mode: SynapseMode): EncodedSignal {
  const entry = V21_SYNAPSE_ENCODING[mode];
  return {
    color: entry.color,
    symbol: entry.icon === "gear" ? "gear" : entry.icon === "spark" ? "star" : "ring",
    pattern: entry.line_style,
    label: entry.label,
  };
}

/** True when the v2.1 palette is fully covered (tests / diagnostics). */
export function hasFullV21Palette(hexes: readonly string[] = V21_PALETTE_HEXES): boolean {
  return V21_PALETTE_HEXES.every((hex) => hexes.includes(hex));
}

/** Matte dithered material in the v2.1 palette. */
export function createV21Material(
  color: string,
  options: DitherOptions & { emissive?: string; emissiveIntensity?: number; roughness?: number; metalness?: number } = {},
): THREE.MeshStandardMaterial {
  const { emissive, emissiveIntensity, roughness, metalness, ...dither } = options;
  const material = createDitherStandardMaterial(
    {
      color: new THREE.Color(color),
      roughness: roughness ?? 0.85,
      metalness: metalness ?? 0.05,
      flatShading: true,
    },
    { levels: dither.levels ?? 6, strength: dither.strength ?? 0.85, scale: dither.scale ?? 1 },
  );
  if (emissive) {
    material.emissive = new THREE.Color(emissive);
    material.emissiveIntensity = emissiveIntensity ?? 0.9;
  }
  return material;
}

/** Shape geometry for the secondary encoding channel (not color alone). */
export function createSymbolGeometry(symbol: ShapeSymbol): THREE.BufferGeometry {
  switch (symbol) {
    case "leaf":
      return new THREE.SphereGeometry(0.5, 6, 4);
    case "cup":
      return new THREE.CylinderGeometry(0.36, 0.28, 0.62, 8);
    case "flask":
      return new THREE.IcosahedronGeometry(0.5, 0);
    case "gear":
      return new THREE.BoxGeometry(0.72, 0.72, 0.72);
    case "feather":
      return new THREE.ConeGeometry(0.28, 0.95, 5);
    case "mote":
      return new THREE.OctahedronGeometry(0.36, 0);
    case "drop":
      return new THREE.ConeGeometry(0.34, 0.8, 7);
    case "cloud":
      return new THREE.DodecahedronGeometry(0.5, 0);
    case "star":
      return new THREE.OctahedronGeometry(0.44, 0);
    case "ring":
    default:
      return new THREE.TorusGeometry(0.34, 0.1, 6, 12);
  }
}

import type { DrawingContent } from "@alders-hollow/shared";
import { parseJsonSafe } from "./format";

export const SHOP_ENDPOINT = "/api/v1/shop";
export const SHOP_CLAIM_ENDPOINT = "/api/v1/shop/claim";
export const CLAIM_SHOP_ENDPOINT = SHOP_CLAIM_ENDPOINT;
export const PURSE_ENDPOINT = "/api/v1/purse";

export interface WinkelGoal {
  id: string;
  title: string;
  why: string;
  target_embers: number;
  balance: number;
  saved: number;
  remaining: number;
  progress: number;
  reached: boolean;
}

export interface WinkelItem {
  artifact_id: number;
  title: string;
  kind: "drawing" | string;
  created_day: number;
  created_at: string;
  price: number;
  status: "available" | "sold";
  claimed_by: string | null;
  claimed_at: string | null;
  sold_day: number | null;
  content: string;
}

export interface WinkelSale {
  artifact_id: number;
  title: string;
  buyer_name: string;
  price: number;
  world_day: number;
  sold_at: string;
}

export interface WinkelPurse {
  currency: string;
  balance: number;
  goal: WinkelGoal;
}

export interface ShopResponse {
  v: number;
  at: string;
  shop: {
    name: string;
    tagline: string;
    currency: string;
    goal: WinkelGoal;
    items: WinkelItem[];
    available_count: number;
    sold_count: number;
    recent_sales: WinkelSale[];
  };
}

export interface PurseResponse {
  v: number;
  at: string;
  purse: WinkelPurse;
}

export interface ClaimShopResponse {
  v: number;
  at: string;
  sale: WinkelSale;
  purse: WinkelPurse;
}

export interface LocalClaim {
  buyer_name: string;
  world_day: number;
  sold_at: string;
}

/** Matches the server's visitor-name rule for shop claims. */
export function validateVisitorName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Leave a name with the print, so Alder knows who took it.";
  if (name.length > 40) return "Keep the name to 40 characters or fewer.";
  if (!/^[\p{L}\p{N} ._'’-]+$/u.test(name)) {
    return "Use letters, numbers and simple punctuation only.";
  }
  return null;
}

export function formatEmber(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return `${safe} Ember`;
}

export function goalPercent(goal: WinkelGoal): number {
  const target = Number.isFinite(goal.target_embers) ? goal.target_embers : 0;
  if (target <= 0) return goal.reached ? 100 : 0;
  const ratio = Number.isFinite(goal.progress) ? goal.progress : goal.balance / target;
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

export function goalRemainingCopy(goal: WinkelGoal): string {
  if (goal.reached || goal.remaining <= 0) {
    return "Put by. The spyglass is paid for; the rest stays in the purse.";
  }
  return `${formatEmber(goal.remaining)} to go.`;
}

/** Safe drawing parser for the shop preview; returns null for malformed content. */
export function parseShopDrawing(content: string): DrawingContent | null {
  const parsed = parseJsonSafe<DrawingContent>(content);
  if (!parsed || parsed.type !== "drawing" || !Array.isArray(parsed.shapes) || parsed.shapes.length === 0) {
    return null;
  }
  return parsed;
}

export function claimErrorText(code: string | undefined, fallback: string): string {
  switch (code) {
    case "SOLD_OUT":
      return "This print is already gone. Someone else took it first.";
    case "NOT_FOUND":
      return "That print is no longer on Alder's shelf.";
    case "VALIDATION_ERROR":
      return fallback || "Check the name and try again.";
    case "RATE_LIMITED":
      return "Too many claims in a short time. Wait a moment before taking another.";
    case "PAYLOAD_TOO_LARGE":
      return "That note was too large for the shop ledger.";
    case "BRAIN_RESTARTING":
      return "Alder's mind is starting up. Try again in a moment.";
    default:
      return fallback || "The claim did not go through. Try again.";
  }
}

export function formatSaleDay(day: number | null | undefined): string {
  return typeof day === "number" && day > 0 ? `day ${day}` : "an earlier day";
}

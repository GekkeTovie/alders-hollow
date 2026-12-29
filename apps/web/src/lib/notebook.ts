import type { MovedPlaceView } from "@alders-hollow/shared";

/** Small pure helpers for the notebook HUD; easy to test without a browser. */
export function notebookPlaceStatusText(place: Pick<MovedPlaceView, "status">): string {
  switch (place.status) {
    case "moved":
      return "not on its fixed place";
    case "carried":
      return "carried";
    case "worn":
      return "worn by Alder";
    default:
      return "at its fixed place";
  }
}

export function notebookTone(kind: "moved" | "returned"): string {
  return kind === "moved"
    ? "border-amber-300/25 bg-amber-300/10 text-amber-100/90"
    : "border-emerald-300/25 bg-emerald-300/10 text-emerald-100/90";
}

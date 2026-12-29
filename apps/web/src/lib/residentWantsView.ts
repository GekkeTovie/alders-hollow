import type {
  ResidentSummary,
  ResidentWantRecord,
  ResidentWantStatus,
  ResidentWantsResponse,
} from "@alders-hollow/shared";

export const RESIDENT_WANT_STATUS_LABELS: Record<ResidentWantStatus, string> = {
  planned: "Planned",
  active: "In progress",
  fulfilled: "Fulfilled",
  blocked: "Blocked",
  expired: "Expired",
};

export interface ResidentCardView {
  resident: ResidentSummary;
  activeWant: ResidentWantRecord | null;
  recent: ResidentWantRecord[];
}

export interface ResidentWantsView {
  cards: ResidentCardView[];
  active: ResidentWantRecord[];
  recent: ResidentWantRecord[];
  activeCount: number;
  fulfilledCount: number;
  total: number;
}

const STATUS_RANK: Record<ResidentWantStatus, number> = {
  active: 0,
  planned: 1,
  blocked: 2,
  expired: 3,
  fulfilled: 4,
};

export function sortResidentWants(wants: ResidentWantRecord[]): ResidentWantRecord[] {
  return [...wants].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.id - a.id);
}

export function buildResidentWantsView(data: ResidentWantsResponse | null): ResidentWantsView | null {
  if (!data) return null;
  const residents = Array.isArray(data.residents) ? data.residents : [];
  const wants = Array.isArray(data.wants) ? data.wants : [];
  const sorted = sortResidentWants(wants);
  const active = sorted.filter((want) => want.status === "planned" || want.status === "active");
  const cards: ResidentCardView[] = residents.map((resident) => {
    const own = sorted.filter((want) => want.resident_id === resident.id);
    const activeWant =
      (resident.active_want_id ? own.find((want) => want.id === resident.active_want_id) : null) ??
      own.find((want) => want.status === "planned" || want.status === "active") ??
      null;
    return { resident, activeWant, recent: own.slice(0, 3) };
  });
  return {
    cards,
    active,
    recent: sorted.slice(0, 12),
    activeCount: active.length,
    fulfilledCount: wants.filter((want) => want.status === "fulfilled").length,
    total: wants.length,
  };
}

export function needPercent(value: number | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(Math.max(0, Math.min(1, value)) * 100);
}

export function wantStatusLabel(status: ResidentWantStatus): string {
  return RESIDENT_WANT_STATUS_LABELS[status] ?? status;
}

export function wantNeedLabel(need: string): string {
  return need.replace(/[_-]+/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

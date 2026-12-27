export type LearningRequestStatus = "pending" | "approved" | "rejected" | "learned" | "failed";

export interface LearningRequest {
  id: number;
  topic: string;
  source_url: string;
  domain: string;
  reason: string;
  requested_by: "alder" | "visitor";
  status: LearningRequestStatus;
  error: string | null;
  created_at: string;
  reviewed_at: string | null;
  learned_at: string | null;
}

export interface LearningWord {
  word: string;
  meaning: string;
  example: string;
  source_url?: string;
  topic?: string;
  created_at?: string;
  used_count?: number;
  last_used_at?: string | null;
}

export interface LearningNote {
  id: number;
  request_id: number | null;
  topic: string;
  title: string;
  url: string;
  domain: string;
  fetched_at: string;
  summary: string;
  facts: string[];
  words: LearningWord[];
  created_at: string;
}

export function learningStatusLabel(status: LearningRequestStatus): string {
  switch (status) {
    case "pending":
      return "Waiting for approval";
    case "approved":
      return "Approved for reading";
    case "rejected":
      return "Declined";
    case "learned":
      return "Learned";
    case "failed":
      return "Reading failed";
  }
}

export function isAllowedLearningUrl(url: string, allowlist: string[]): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return allowlist.some((entry) => host === entry || host.endsWith(`.${entry}`));
  } catch {
    return false;
  }
}

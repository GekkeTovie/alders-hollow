import type { MakerRequestRecord } from "@alders-hollow/shared";

function clean(text: string, max: number): string {
  const value = text.replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function makerLabel(addressAs: string): string {
  const raw = addressAs.replace(/\s+/g, " ").trim() || "de Maker";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Korte, droge Nederlandse reactie van Alder op een granted/declined antwoord. */
export function makerReactionText(request: MakerRequestRecord, addressAs = "de Maker"): string {
  const title = clean(request.title, 48);
  const note = clean(request.maker_note, 140);
  const maker = makerLabel(addressAs);
  if (request.status === "granted") {
    if (note) return `${maker} keurde "${title}" goed: ${note} Ik begin met het eerste experiment.`;
    return `${maker} keurde "${title}" goed. Ik begin met het eerste experiment.`;
  }
  if (request.status === "declined") {
    if (note) return `${maker} wees "${title}" af: ${note} Ik improviseer met wat ik heb.`;
    return `${maker} wees "${title}" af. Ik improviseer met wat ik heb.`;
  }
  return `Mijn verzoek "${title}" ligt nog bij ${addressAs}.`;
}

/** Herinnering die Alder na een Maker-antwoord bewaart. */
export function makerMemoryText(request: MakerRequestRecord, addressAs = "de Maker"): string {
  const title = clean(request.title, 80);
  const note = clean(request.maker_note, 200);
  const maker = makerLabel(addressAs);
  if (request.status === "granted") {
    return note
      ? `${maker} keurde mijn verzoek "${title}" goed: ${note}`
      : `${maker} keurde mijn verzoek "${title}" goed.`;
  }
  if (request.status === "declined") {
    return note
      ? `${maker} wees mijn verzoek "${title}" af: ${note}`
      : `${maker} wees mijn verzoek "${title}" af.`;
  }
  return `Mijn verzoek "${title}" wacht op ${addressAs}.`;
}

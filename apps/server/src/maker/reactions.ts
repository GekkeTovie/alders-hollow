import type { MakerRequestRecord } from "@alders-hollow/shared";

function clean(text: string, max: number): string {
  const value = text.replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function makerLabel(addressAs: string): string {
  const raw = addressAs.replace(/\s+/g, " ").trim() || "de Maker";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Short, dry English reaction from Alder to a granted/declined answer. */
export function makerReactionText(request: MakerRequestRecord, addressAs = "the Maker"): string {
  const title = clean(request.title, 48);
  const note = clean(request.maker_note, 140);
  const maker = makerLabel(addressAs);
  if (request.status === "granted") {
    if (note) return `${maker} granted "${title}": ${note} I begin with the first experiment.`;
    return `${maker} granted "${title}". I begin with the first experiment.`;
  }
  if (request.status === "declined") {
    if (note) return `${maker} declined "${title}": ${note} I improvise with what I have.`;
    return `${maker} declined "${title}". I improvise with what I have.`;
  }
  return `My request "${title}" is still with ${addressAs}.`;
}

/** Memory Alder keeps after a Maker answer. */
export function makerMemoryText(request: MakerRequestRecord, addressAs = "the Maker"): string {
  const title = clean(request.title, 80);
  const note = clean(request.maker_note, 200);
  const maker = makerLabel(addressAs);
  if (request.status === "granted") {
    return note
      ? `${maker} granted my request "${title}": ${note}`
      : `${maker} granted my request "${title}".`;
  }
  if (request.status === "declined") {
    return note
      ? `${maker} declined my request "${title}": ${note}`
      : `${maker} declined my request "${title}".`;
  }
  return `My request "${title}" waits with ${addressAs}.`;
}

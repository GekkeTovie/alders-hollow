"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorldContextMenuInfo } from "@/lib/worldControls";
import { locationName } from "@/lib/config";
import { cn } from "./Ui";

export type PanelId =
  | "behavior"
  | "stats"
  | "interests"
  | "creations"
  | "memories"
  | "beliefs"
  | "sheet"
  | "facts";

export type PanelView = PanelId | "menu";

export const PANEL_ITEMS: { id: PanelId; label: string; hint: string }[] = [
  { id: "behavior", label: "Wat Alder nu doet", hint: "Actie, gedachte, uitspraak en hulp" },
  { id: "stats", label: "Stats & behoeften", hint: "7 percentages, stemming en energie" },
  { id: "interests", label: "Interesses", hint: "Waar Alder warm voor loopt" },
  { id: "creations", label: "Tekeningen & creaties", hint: "Atelier, code en klank" },
  { id: "memories", label: "Herinneringen", hint: "Wat Alder onthoudt" },
  { id: "beliefs", label: "Overtuigingen", hint: "Wat Alder gelooft en leerde" },
  { id: "sheet", label: "Karakterblad", hint: "Kern, drijfveren en eigenaardigheden" },
  { id: "facts", label: "Feiten", hint: "Publieke cijfers over de Hollow" },
];

export const PANEL_TITLES: Record<PanelView, string> = {
  menu: "Panelen",
  behavior: "Wat Alder nu doet",
  stats: "Stats & behoeften",
  interests: "Interesses",
  creations: "Tekeningen & creaties",
  memories: "Herinneringen",
  beliefs: "Overtuigingen",
  sheet: "Karakterblad",
  facts: "Feiten",
};

export function WorldContextMenu({
  info,
  onSelectPanel,
  onSelectLocation,
  onOpenShrine,
  onClose,
}: {
  info: WorldContextMenuInfo;
  onSelectPanel: (panel: PanelId) => void;
  onSelectLocation: (locationId: string) => void;
  onOpenShrine: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 8, top: 8 });

  useLayoutEffect(() => {
    const width = menuRef.current?.offsetWidth ?? 244;
    const height = menuRef.current?.offsetHeight ?? 420;
    const margin = 8;
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 390;
    const viewportH = typeof window !== "undefined" ? window.innerHeight : 720;
    const left = Math.max(margin, Math.min(info.clientX, viewportW - width - margin));
    const top = Math.max(margin, Math.min(info.clientY, viewportH - height - margin));
    setPos({ left, top });
  }, [info.clientX, info.clientY]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    const close = () => onClose();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, { passive: true });
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [onClose]);

  const pick = (panel: PanelId) => {
    onClose();
    onSelectPanel(panel);
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      data-testid="world-context-menu"
      aria-label="Wereldmenu"
      className="pointer-events-auto fixed z-[80] w-[244px] overflow-hidden rounded-2xl border border-white/12 bg-[#0b111c]/95 p-1.5 shadow-[0_22px_60px_rgba(0,0,0,0.55)] backdrop-blur-md"
      style={{ left: pos.left, top: pos.top }}
    >
      {info.locationId ? (
        <>
          <p className="px-2.5 pb-1 pt-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            {locationName(info.locationId)}
          </p>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onSelectLocation(info.locationId as string);
            }}
            className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-parchment/85 transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            Bekijk locatie
          </button>
          {info.locationId === "shrine" ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onOpenShrine();
              }}
              className="flex min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-lantern/90 transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              Briefje achterlaten
            </button>
          ) : null}
          <div className="my-1 h-px bg-white/10" />
        </>
      ) : info.alder ? (
        <>
          <p className="px-2.5 pb-1 pt-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/70">Alder</p>
          <div className="my-1 h-px bg-white/10" />
        </>
      ) : null}

      {PANEL_ITEMS.map((item, index) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          data-testid={`world-menu-${item.id}`}
          onClick={() => pick(item.id)}
          className={cn(
            "flex min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-parchment/85 transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
            index === 0 && "font-medium",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { WorldContextMenuInfo } from "@/lib/worldControls";
import { locationName } from "@/lib/config";
import { cn } from "./Ui";

export type PanelId =
  | "behavior"
  | "log"
  | "stats"
  | "interests"
  | "creations"
  | "memories"
  | "beliefs"
  | "sheet"
  | "crafting"
  | "facts";

export type PanelView = PanelId | "menu";

export const PANEL_ITEMS: { id: PanelId; label: string; hint: string }[] = [
  { id: "behavior", label: "What Alder is doing", hint: "Action and favours" },
  { id: "log", label: "Log", hint: "Thoughts, speech and steps" },
  { id: "stats", label: "Stats & needs", hint: "Needs, mood and energy" },
  { id: "interests", label: "Interests", hint: "What Alder is passionate about" },
  { id: "creations", label: "Drawings & creations", hint: "Atelier, code and sound" },
  { id: "memories", label: "Memories", hint: "What Alder remembers" },
  { id: "beliefs", label: "Beliefs", hint: "What Alder believes and learned" },
  { id: "sheet", label: "Character sheet", hint: "Core, drives and quirks" },
  { id: "crafting", label: "Crafting & Trade", hint: "Recipes, Echo and Embers" },
  { id: "facts", label: "About & facts", hint: "Public numbers about the Hollow" },
];

export const PANEL_TITLES: Record<PanelView, string> = {
  menu: "Panels",
  behavior: "What Alder is doing",
  log: "Log",
  stats: "Stats & needs",
  interests: "Interests",
  creations: "Drawings & creations",
  memories: "Memories",
  beliefs: "Beliefs",
  sheet: "Character sheet",
  crafting: "Crafting & Trade",
  facts: "About & facts",
};

export function WorldContextMenu({
  info,
  onSelectPanel,
  onSelectLocation,
  onOpenShrine,
  onOpenInventory,
  onOpenGift,
  onFollowAlder,
  onClose,
}: {
  info: WorldContextMenuInfo;
  onSelectPanel: (panel: PanelId) => void;
  onSelectLocation: (locationId: string) => void;
  onOpenShrine: () => void;
  onOpenInventory?: () => void;
  onOpenGift?: () => void;
  onFollowAlder?: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 8, top: 8 });

  useLayoutEffect(() => {
    const width = menuRef.current?.offsetWidth ?? 244;
    const height = menuRef.current?.offsetHeight ?? 460;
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

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus();
  }, []);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(current + 1 + items.length) % items.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(current - 1 + items.length) % items.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  };

  const pick = (panel: PanelId) => {
    onClose();
    onSelectPanel(panel);
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      data-testid="world-context-menu"
      aria-label="World menu"
      onKeyDown={onMenuKeyDown}
      className="pointer-events-auto fixed z-[80] max-h-[calc(100dvh-1rem)] w-[244px] overflow-y-auto rounded-2xl border border-white/12 bg-[#0b111c]/95 p-1.5 shadow-[0_22px_60px_rgba(0,0,0,0.55)] backdrop-blur-md"
      style={{ left: pos.left, top: pos.top, maxHeight: `calc(100dvh - ${pos.top}px - 8px)` }}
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
            className="flex min-h-[44px] sm:min-h-[38px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-parchment/85 transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            View location
          </button>
          {info.locationId === "shrine" ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onOpenShrine();
              }}
              className="flex min-h-[44px] sm:min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-lantern/90 transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              Leave a note
            </button>
          ) : null}
          <div className="my-1 h-px bg-white/10" />
        </>
      ) : info.alder ? (
        <>
          <p className="px-2.5 pb-1 pt-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/70">Alder</p>
          {onFollowAlder ? (
            <button
              type="button"
              role="menuitem"
              data-testid="world-menu-follow-alder"
              onClick={() => {
                onClose();
                onFollowAlder();
              }}
              className="flex min-h-[44px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-lantern/90 transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50 sm:min-h-[44px] sm:min-h-[38px]"
            >
              Follow Alder
            </button>
          ) : null}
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
            "flex min-h-[44px] sm:min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-parchment/85 transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
            index === 0 && "font-medium",
          )}
        >
          {item.label}
        </button>
      ))}

      {onOpenInventory || onOpenGift ? <div className="my-1 h-px bg-white/10" /> : null}
      {onOpenInventory ? (
        <button
          type="button"
          role="menuitem"
          data-testid="world-menu-inventory"
          onClick={() => {
            onClose();
            onOpenInventory();
          }}
          className="flex min-h-[44px] sm:min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-lantern/90 transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
        >
          Satchel &amp; Grimoire
        </button>
      ) : null}
      {onOpenGift ? (
        <button
          type="button"
          role="menuitem"
          data-testid="world-menu-gift"
          onClick={() => {
            onClose();
            onOpenGift();
          }}
          className="flex min-h-[44px] sm:min-h-[38px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-hollow-lantern/90 transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
        >
          Gift to Alder
        </button>
      ) : null}
      <div className="my-1 h-px bg-white/10" />
      <p className="px-2.5 pb-1 pt-1 text-[10px] text-white/40">Pages</p>
      <div className="grid grid-cols-2 gap-1">
        {[
          { href: "/map", label: "Map" },
          { href: "/brain", label: "Brain MRI" },
          { href: "/memories", label: "Memories" },
          { href: "/wants", label: "Wants" },
          { href: "/bounties", label: "Bounties" },
          { href: "/admin", label: "Admin" },
          { href: "/developers", label: "Developers" },
        ].map((page) => (
          <Link
            key={page.href}
            href={page.href}
            role="menuitem"
            data-testid={`world-menu-page-${page.href.slice(1)}`}
            onClick={onClose}
            className="flex min-h-[40px] items-center justify-center rounded-xl border border-white/10 px-2 text-center text-[11px] text-hollow-parchment/75 transition hover:border-hollow-lantern/40 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            {page.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

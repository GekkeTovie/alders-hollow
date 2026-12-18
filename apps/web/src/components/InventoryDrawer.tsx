"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  AlchemyRecipe,
  InventoryItem,
  InventoryResponse,
  ItemCatalogEntry,
} from "@alders-hollow/shared";
import {
  STORAGE_SLOT_UI,
  assetStatusUi,
  categoryUi,
  effectFxUi,
  effectModifierLines,
  effectRemainingMs,
  formatRemaining,
  sourceUi,
} from "@/lib/v21Ui";
import { useNowMs } from "@/lib/hooks";
import { formatDateTime, prettyId } from "@/lib/format";
import { Icon } from "./Icon";
import { ItemPreviewModal } from "./ItemPreviewModal";
import {
  AssetStatusBadge,
  CategoryBadge,
  EffectBadge,
  ItemThumb,
  type ItemPreviewModel,
} from "./V21Bits";
import { cn } from "./Ui";

const STATION_LABELS: Record<string, string> = {
  atelier: "Alchemy Atelier",
  sound_corner: "Sound Corner",
  terminal_cafe: "The Old Terminal",
  roost: "The Roost",
};

type DrawerTab = "satchel" | "grimoire" | "effects";

function previewFromInventory(entry: InventoryItem): ItemPreviewModel {
  const item = entry.item;
  const source = sourceUi(entry.source);
  const slot = STORAGE_SLOT_UI[entry.storage_slot];
  const meta: Array<{ label: string; value: string }> = [
    { label: "Quantity", value: `×${entry.quantity}` },
    { label: "Storage", value: slot.label },
    { label: "Source", value: source.label },
    { label: "Acquired", value: `Day ${entry.acquired_day}` },
  ];
  if (entry.source_note) meta.push({ label: "Note", value: entry.source_note });
  if (entry.placed_pos) {
    meta.push({
      label: "Placed",
      value: "Placed in the world",
    });
  }
  return {
    slug: item.slug,
    name: item.name,
    category: item.category,
    description: item.description,
    effects: item.effects,
    alchemyTags: item.alchemy_tags,
    inventedBy: item.invented_by,
    assetStatus: item.asset_status,
    modelGlbUrl: item.model_glb_url,
    photoUrl: item.photo_url,
    meta,
  };
}

function previewFromCatalog(
  item: ItemCatalogEntry,
  extraMeta: Array<{ label: string; value: string }> = [],
): ItemPreviewModel {
  return {
    slug: item.slug,
    name: item.name,
    category: item.category,
    description: item.description,
    effects: item.effects,
    alchemyTags: item.alchemy_tags,
    inventedBy: item.invented_by,
    assetStatus: item.asset_status,
    modelGlbUrl: item.model_glb_url,
    photoUrl: item.photo_url,
    meta: [{ label: "Catalog day", value: `Day ${item.created_day}` }, ...extraMeta],
  };
}

function ItemRow({ entry, onInspect }: { entry: InventoryItem; onInspect: () => void }) {
  const item = entry.item;
  const source = sourceUi(entry.source);
  const asset = assetStatusUi(item.asset_status);
  const category = categoryUi(item.category);
  return (
    <button
      type="button"
      data-testid={`inventory-item-${entry.item_slug}`}
      onClick={onInspect}
      className="flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.025] p-2 text-left transition hover:border-hollow-lantern/40 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
    >
      <ItemThumb
        slug={item.slug}
        name={item.name}
        category={item.category}
        photoUrl={item.photo_url}
        ready={item.asset_status === "ready"}
        className="h-12 w-12"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-words text-xs font-semibold text-hollow-parchment">{item.name}</span>
          <span className="shrink-0 font-mono text-[11px] text-hollow-lantern">×{entry.quantity}</span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="inline-flex items-center gap-1 text-[10px] text-white/50">
            <Icon name={category.symbol} className="h-3 w-3" style={{ color: category.color }} />
            {category.label}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-white/45">
            <Icon name={source.symbol} className="h-3 w-3" style={{ color: source.color }} />
            {source.label}
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1">
          <span
            className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.06em]"
            style={{ borderColor: `${asset.color}55`, color: asset.color }}
          >
            <Icon name={asset.symbol} className="h-2.5 w-2.5" />
            {asset.label}
          </span>
        </span>
      </span>
    </button>
  );
}

function RecipeRow({
  recipe,
  nameForSlug,
  onInspect,
}: {
  recipe: AlchemyRecipe;
  nameForSlug: (slug: string) => string;
  onInspect: () => void;
}) {
  const result = recipe.result_item;
  return (
    <article className="rounded-xl border border-white/10 bg-white/[0.025] p-2.5">
      <div className="flex min-w-0 items-start gap-2.5">
        <ItemThumb
          slug={result.slug}
          name={result.name}
          category={result.category}
          photoUrl={result.photo_url}
          ready={result.asset_status === "ready"}
          className="h-12 w-12"
        />
        <div className="min-w-0 flex-1">
          <p className="break-words text-xs font-semibold text-hollow-parchment">{result.name}</p>
          <p className="mt-0.5 text-[10px] text-white/45">
            {STATION_LABELS[recipe.station] ?? prettyId(recipe.station)} · crafted {recipe.times_crafted}× · day{" "}
            {recipe.discovered_day}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <CategoryBadge category={result.category} />
            <AssetStatusBadge status={result.asset_status} />
          </div>
        </div>
        <button
          type="button"
          onClick={onInspect}
          className="btn-ghost min-h-[44px] shrink-0 !px-2.5 !py-1 !text-[10px] sm:min-h-[32px]"
        >
          Inspect
        </button>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-white/55">
        <span className="font-mono uppercase tracking-[0.1em] text-white/35">Ingredients:</span>
        {recipe.ingredients.map((slug, index) => (
          <span key={`${recipe.id}-${slug}-${index}`} className="rounded-full border border-white/10 px-1.5 py-0.5">
            {nameForSlug(slug)}
          </span>
        ))}
      </p>
      {recipe.discovery_note ? (
        <p className="mt-1.5 break-words border-l-2 border-hollow-lantern/40 pl-2 text-[11px] italic leading-relaxed text-hollow-parchment/70">
          {result.invented_by ? `Invented by ${result.invented_by}: ` : ""}
          {recipe.discovery_note}
        </p>
      ) : null}
    </article>
  );
}

export function InventoryDrawer({
  open,
  onClose,
  inventory,
  loading,
  error,
  onRefresh,
  onOpenGift,
}: {
  open: boolean;
  onClose: () => void;
  inventory: InventoryResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenGift?: () => void;
}) {
  const [tab, setTab] = useState<DrawerTab>("satchel");
  const [preview, setPreview] = useState<ItemPreviewModel | null>(null);
  const [previewEyebrow, setPreviewEyebrow] = useState("Satchel item · 3D turntable");
  const nowMs = useNowMs(open, 1000);

  useEffect(() => {
    if (!open) setPreview(null);
  }, [open]);

  const catalogBySlug = useMemo(() => {
    const map = new Map<string, ItemCatalogEntry>();
    for (const entry of inventory?.catalog ?? []) map.set(entry.slug, entry);
    return map;
  }, [inventory]);

  const activeEffects = useMemo(
    () => (inventory?.active_effects ?? []).filter((effect) => effectRemainingMs(effect.expires_at, nowMs) > 0),
    [inventory, nowMs],
  );

  const groups: Array<{ slot: "satchel" | "roost_shelf" | "atelier_bench" | "world_placed"; items: InventoryItem[] }> = [
    { slot: "satchel", items: inventory?.satchel ?? [] },
    { slot: "roost_shelf", items: inventory?.roost_shelf ?? [] },
    { slot: "atelier_bench", items: inventory?.atelier_bench ?? [] },
    { slot: "world_placed", items: inventory?.world_placed ?? [] },
  ];

  const nameForSlug = (slug: string) => catalogBySlug.get(slug)?.name ?? prettyId(slug);

  if (!open) return null;

  return (
    <>
      <section
        data-testid="inventory-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Satchel and Alchemical Grimoire"
        className="pointer-events-auto fixed inset-x-2 bottom-2 top-16 z-[75] flex select-text flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0b111c]/97 shadow-[0_26px_70px_rgba(0,0,0,0.6)] backdrop-blur-md lg:inset-x-auto lg:bottom-4 lg:left-auto lg:right-2 lg:top-4 lg:w-[390px]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5">
          <div className="min-w-0">
            <p className="eyebrow">Alder&apos;s Hollow</p>
            <h2 className="truncate font-display text-lg leading-tight text-hollow-parchment">Satchel &amp; Grimoire</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh inventory"
              title="Refresh inventory"
              className="inline-flex h-11 w-11 items-center justify-center sm:h-9 sm:w-9 rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              <Icon name="refresh" className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
            <button
              type="button"
              data-testid="inventory-close"
              onClick={onClose}
              aria-label="Close satchel and grimoire"
              className="inline-flex h-11 w-11 items-center justify-center sm:h-9 sm:w-9 rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-white/10 px-3 pb-2.5 pt-2">
          <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.025] p-0.5" role="tablist" aria-label="Inventory tabs">
            {(
              [
                { id: "satchel" as const, label: `Satchel ${inventory?.satchel.length ?? 0}`, icon: "satchel" },
                { id: "grimoire" as const, label: `Grimoire ${inventory?.recipes.length ?? 0}`, icon: "book" },
                { id: "effects" as const, label: `Effects ${activeEffects.length}`, icon: "spark" },
              ] as const
            ).map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                data-testid={`inventory-tab-${entry.id}`}
                onClick={() => setTab(entry.id)}
                className={cn(
                  "inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1.5 text-[10px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50 sm:min-h-[34px]",
                  tab === entry.id ? "bg-hollow-lantern text-hollow-ink" : "text-white/60 hover:text-hollow-parchment",
                )}
              >
                <Icon name={entry.icon} className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{entry.label}</span>
              </button>
            ))}
          </div>
          {activeEffects.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Active potion and food effects">
              {activeEffects.map((effect) => (
                <EffectBadge
                  key={effect.id}
                  label={effect.label}
                  visualFx={effect.visual_fx}
                  remaining={formatRemaining(effectRemainingMs(effect.expires_at, nowMs))}
                />
              ))}
            </div>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {inventory?.crafting_limits ? (() => {
            const limits = inventory.crafting_limits!;
            return (
              <div
                data-testid="crafting-limits-panel"
                aria-label="Alder's daily and stock crafting limits"
                className={cn(
                  "mb-3 rounded-xl border px-2.5 py-2 text-[10px] leading-relaxed",
                  limits.limit_code
                    ? "border-amber-300/35 bg-amber-300/[0.08] text-amber-100/90"
                    : "border-white/10 bg-white/[0.025] text-white/65",
                )}
              >
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono uppercase tracking-[0.1em] text-white/45">
                  <span>Daily limits</span>
                  <span data-testid="limit-brew">Brew {limits.brewed_today}/{limits.max_brewed_per_day}</span>
                  <span data-testid="limit-craft">Craft {limits.crafted_today}/{limits.max_crafted_per_day}</span>
                  <span data-testid="limit-new">New {limits.new_items_today}/{limits.max_new_items_per_day}</span>
                  <span data-testid="limit-stock" className="ml-auto">Stock {limits.total_items}/{limits.max_total_items}</span>
                </p>
                {limits.message ? (
                  <p data-testid="limit-message" className="mt-1 text-amber-100/90">{limits.message}</p>
                ) : (
                  <p className="mt-1 text-white/45">
                    New today: {limits.room_new_today} left · Stock room: {limits.room_stock} left
                  </p>
                )}
              </div>
            );
          })() : null}
          {error ? (
            <p role="alert" className="mb-2 rounded-xl border border-violet-300/25 bg-violet-300/[0.06] px-3 py-2 text-[11px] text-violet-100/90">
              The satchel could not be read. {error}
            </p>
          ) : null}
          {loading && !inventory ? (
            <div className="space-y-2" aria-label="Loading inventory">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="h-16 animate-pulse rounded-xl border border-white/10 bg-white/[0.025]" />
              ))}
            </div>
          ) : null}

          {inventory && tab === "satchel" ? (
            <div className="space-y-4">
              {groups.every((group) => group.items.length === 0) ? (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs leading-relaxed text-white/45">
                  Alder&apos;s satchel is empty. He scavenges ingredients, brews potions and receives gifts from visitors and Tik.
                </p>
              ) : null}
              {groups.map((group) => {
                if (group.items.length === 0) return null;
                const slotUi = STORAGE_SLOT_UI[group.slot];
                return (
                  <div key={group.slot}>
                    <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">
                      <Icon name={slotUi.symbol} className="h-3.5 w-3.5" style={{ color: slotUi.color }} />
                      {slotUi.label} · {group.items.length}
                    </p>
                    <div className="space-y-1.5">
                      {group.items.map((entry) => (
                        <ItemRow
                          key={entry.id}
                          entry={entry}
                          onInspect={() => {
                            setPreviewEyebrow("Satchel item · 3D turntable");
                            setPreview(previewFromInventory(entry));
                          }}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {inventory && tab === "grimoire" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
                <p className="flex items-center gap-2 text-xs text-hollow-parchment/85">
                  <Icon name="book" className="h-4 w-4 text-hollow-lantern" />
                  Alchemical Grimoire
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-white/45">
                  {inventory.known_recipes_count} known recipe{inventory.known_recipes_count === 1 ? "" : "s"}. Every mix Alder
                  discovers is kept here so he can re-brew favorites or iterate on them.
                </p>
              </div>
              {inventory.recipes.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs leading-relaxed text-white/45">
                  No recipes discovered yet. Alder can mix 2–3 items at the Alchemy Atelier to invent a new potion.
                </p>
              ) : (
                <div className="space-y-2">
                  {inventory.recipes.map((recipe) => (
                    <RecipeRow
                      key={recipe.id}
                      recipe={recipe}
                      nameForSlug={nameForSlug}
                      onInspect={() => {
                        const station = STATION_LABELS[recipe.station] ?? prettyId(recipe.station);
                        const extra: Array<{ label: string; value: string }> = [
                          { label: "Recipe", value: recipe.ingredients.map(nameForSlug).join(" + ") },
                          { label: "Station", value: station },
                          { label: "Crafted", value: `${recipe.times_crafted}× since day ${recipe.discovered_day}` },
                        ];
                        if (recipe.discovery_note) extra.push({ label: "Note", value: recipe.discovery_note });
                        setPreviewEyebrow("Grimoire recipe · 3D turntable");
                        setPreview(previewFromCatalog(recipe.result_item, extra));
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {inventory && tab === "effects" ? (
            <div className="space-y-2">
              {activeEffects.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs leading-relaxed text-white/45">
                  No active effects. Potions and food Alder consumes apply timed buffs and a small 3D aura around him.
                </p>
              ) : (
                activeEffects.map((effect) => {
                  const fx = effectFxUi(effect.visual_fx);
                  const lines = effectModifierLines(effect.modifiers);
                  return (
                    <article key={effect.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <EffectBadge
                          label={effect.label}
                          visualFx={effect.visual_fx}
                          remaining={formatRemaining(effectRemainingMs(effect.expires_at, nowMs))}
                        />
                        <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.1em] text-white/40">
                          <Icon name={fx.symbol} className="h-3 w-3" style={{ color: fx.color }} />
                          {fx.label}
                        </span>
                      </div>
                      {lines.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {lines.map((line) => (
                            <span
                              key={line}
                              className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-hollow-parchment/80"
                            >
                              {line}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <p className="mt-2 font-mono text-[9px] text-white/30">
                        Started {formatDateTime(effect.started_at)} · expires {formatDateTime(effect.expires_at)}
                        {effect.source_item_slug ? ` · ${nameForSlug(effect.source_item_slug)}` : ""}
                      </p>
                    </article>
                  );
                })
              )}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-3 py-2">
          <p className="min-w-0 flex-1 text-[10px] leading-relaxed text-white/40">
            New 3D models and studio photos appear here as soon as they are ready.
          </p>
          {onOpenGift ? (
            <button type="button" onClick={onOpenGift} className="btn-primary min-h-[44px] !px-3 !py-1.5 !text-[10px] sm:min-h-[34px]">
              <Icon name="gift" className="h-3.5 w-3.5" />
              Gift to Alder
            </button>
          ) : null}
        </div>
      </section>

      <ItemPreviewModal model={preview} eyebrow={previewEyebrow} onClose={() => setPreview(null)} />
    </>
  );
}

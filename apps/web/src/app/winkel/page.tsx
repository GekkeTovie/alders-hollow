"use client";

import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, claimShopItem, fetchShop } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import {
  claimErrorText,
  formatEmber,
  formatSaleDay,
  goalPercent,
  goalRemainingCopy,
  parseShopDrawing,
  validateVisitorName,
  type LocalClaim,
  type ShopResponse,
  type WinkelGoal,
  type WinkelItem,
  type WinkelSale,
} from "@/lib/winkel";
import { DrawingSvg } from "@/components/ArtifactViewer";
import { Icon } from "@/components/Icon";
import { Badge, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Panel, cn } from "@/components/Ui";

function PrintPreview({ item }: { item: WinkelItem }) {
  const drawing = useMemo(() => parseShopDrawing(item.content), [item.content]);
  if (drawing) {
    return (
      <div className="h-full w-full overflow-hidden rounded-lg border border-[rgba(232,217,184,0.12)] bg-[#0b1019]">
        <DrawingSvg data={drawing} className="h-full w-full object-cover" />
      </div>
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center rounded-lg border border-dashed border-[rgba(232,217,184,0.18)] bg-[rgba(232,217,184,0.02)]">
      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[rgba(232,217,184,0.45)]">sketch</span>
    </div>
  );
}

function PursePanel({
  goal,
  availableCount,
  soldCount,
}: {
  goal: WinkelGoal;
  availableCount: number;
  soldCount: number;
}) {
  const percent = goalPercent(goal);
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">Alder&apos;s purse</p>
          <h2 className="mt-1 font-display text-2xl leading-tight text-hollow-parchment sm:text-3xl">{goal.title}</h2>
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">{goal.why}</p>
        </div>
        <Badge tone={goal.reached ? "teal" : "amber"} className="shrink-0">
          {goal.reached ? "Put by" : `${percent}% saved`}
        </Badge>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
        <p className="font-display text-2xl text-hollow-lantern">
          {formatEmber(goal.balance)}
          <span className="ml-2 font-sans text-[12px] text-[rgba(232,217,184,0.58)]">of {formatEmber(goal.target_embers)}</span>
        </p>
        <p className="text-[12px] text-[rgba(232,217,184,0.72)]">{goalRemainingCopy(goal)}</p>
      </div>

      <div
        className="mt-2 h-2.5 w-full overflow-hidden rounded-full border border-[rgba(232,217,184,0.16)] bg-[rgba(232,217,184,0.06)]"
        role="progressbar"
        aria-label={`Purse progress toward ${goal.title}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none",
            goal.reached ? "bg-[#5EAAA8]" : "bg-hollow-lantern",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[rgba(232,217,184,0.62)]">
        <span>
          <strong className="font-semibold text-hollow-parchment">{availableCount}</strong> prints on the shelf
        </span>
        <span>
          <strong className="font-semibold text-hollow-parchment">{soldCount}</strong> already taken
        </span>
      </div>
    </Panel>
  );
}

export default function WinkelPage() {
  const { data, loading, error, refresh, lastUpdated } = usePolled<ShopResponse>(fetchShop, 15000);
  const [claims, setClaims] = useState<Record<number, LocalClaim>>({});
  const [goalOverride, setGoalOverride] = useState<WinkelGoal | null>(null);
  const [localSales, setLocalSales] = useState<WinkelSale[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [visitorName, setVisitorName] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string | null>(null);

  const shop = data?.shop ?? null;
  const goal = goalOverride ?? shop?.goal ?? null;

  const items: WinkelItem[] = useMemo(() => {
    if (!shop) return [];
    return shop.items.map((item) => {
      const local = claims[item.artifact_id];
      if (!local) return item;
      return {
        ...item,
        status: "sold" as const,
        claimed_by: local.buyer_name,
        claimed_at: local.sold_at,
        sold_day: local.world_day,
      };
    });
  }, [shop, claims]);

  const recentSales: WinkelSale[] = useMemo(() => {
    if (!shop) return [];
    const seen = new Set<number>();
    const merged: WinkelSale[] = [];
    for (const sale of [...localSales, ...shop.recent_sales]) {
      if (seen.has(sale.artifact_id)) continue;
      seen.add(sale.artifact_id);
      merged.push(sale);
    }
    return merged.slice(0, 10);
  }, [shop, localSales]);

  const availableCount = shop ? Math.max(0, shop.available_count - Object.keys(claims).length) : 0;
  const soldCount = shop ? shop.sold_count + Object.keys(claims).length : 0;

  const openClaim = (artifactId: number) => {
    setSelectedId(artifactId);
    setClaimError(null);
    setAnnouncement(null);
  };

  const closeClaim = () => {
    if (busyId !== null) return;
    setSelectedId(null);
    setClaimError(null);
  };

  const onClaim = async (event: FormEvent<HTMLFormElement>, item: WinkelItem) => {
    event.preventDefault();
    const invalid = validateVisitorName(visitorName);
    if (invalid) {
      setClaimError(invalid);
      return;
    }
    const clean = visitorName.trim();
    setBusyId(item.artifact_id);
    setClaimError(null);
    try {
      const response = await claimShopItem(item.artifact_id, clean);
      setClaims((current) => ({
        ...current,
        [item.artifact_id]: {
          buyer_name: response.sale.buyer_name,
          world_day: response.sale.world_day,
          sold_at: response.sale.sold_at,
        },
      }));
      setLocalSales((current) => [response.sale, ...current]);
      setGoalOverride(response.purse.goal);
      setSelectedId(null);
      setVisitorName("");
      setAnnouncement(
        `"${item.title}" is on its way to ${response.sale.buyer_name}. ${formatEmber(response.sale.price)} went into Alder's purse.`,
      );
      refresh();
    } catch (err) {
      const text =
        err instanceof ApiError ? claimErrorText(err.code, err.message) : claimErrorText(undefined, errorMessage(err));
      setClaimError(text);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="pb-24">
      <div className={cn(CONTAINER, "max-w-6xl pt-8 sm:pt-10")}>
        <header className="min-w-0 border-b border-[rgba(232,217,184,0.14)] pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-hollow-lantern/80">Prints &amp; beurs</p>
              <h1 className="mt-1.5 font-display text-4xl leading-none tracking-tight text-hollow-parchment sm:text-5xl">
                Alder&apos;s Winkel
              </h1>
              <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                Every drawing is printed once. When it goes, it is gone. Whoever takes a print leaves its price in Ember in
                Alder&apos;s purse; he is saving for a brass spyglass to watch the stars from The Roost.
              </p>
              <p className="mt-2 font-display text-[15px] italic text-[rgba(232,217,184,0.62)]">
                &ldquo;One of each, and I hear who took every one.&rdquo;
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastUpdated ? (
                <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                  Updated {new Date(lastUpdated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
              <button
                type="button"
                onClick={refresh}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(232,217,184,0.22)] bg-[rgba(232,217,184,0.04)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
              >
                <Icon name="refresh" className="h-4 w-4" />
                Refresh
              </button>
            </div>
          </div>
        </header>

        <div className="space-y-7 pt-6">
          {error && data ? (
            <p role="alert" className="rounded-lg border border-[#E0895B]/45 bg-[#E0895B]/10 px-3 py-2 text-[12px] text-[#F6D3BE]">
              Live signal interrupted: {error}. Showing the last reading.
            </p>
          ) : null}

          {announcement ? (
            <p
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 rounded-lg border border-[#5EAAA8]/45 bg-[#5EAAA8]/10 px-3 py-2.5 text-[13px] text-[#CFEAE6]"
            >
              <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{announcement}</span>
            </p>
          ) : null}

          {!shop || !goal ? (
            error && !data ? (
              <ErrorBlock message={`The shop could not be read. ${error}`} onRetry={refresh} />
            ) : loading ? (
              <LoadingBlock label="Opening Alder's winkel…" />
            ) : (
              <ErrorBlock message="The shop is closed for a moment. No answer from the Hollow." onRetry={refresh} />
            )
          ) : (
            <>
              <PursePanel goal={goal} availableCount={availableCount} soldCount={soldCount} />

              <section aria-label="Prints on the shelf" className="min-w-0">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <h2 className="font-display text-2xl text-hollow-parchment">On the shelf</h2>
                  <p className="text-[12px] text-[rgba(232,217,184,0.6)]">
                    {shop.currency === "ember" ? "Prices in Ember · one of each" : "One of each"}
                  </p>
                </div>
                {items.length === 0 ? (
                  <div className="mt-3">
                    <EmptyBlock title="The shelf is still bare">
                      Alder has not finished a drawing for the shop yet. Come back after his next night in the atelier.
                    </EmptyBlock>
                  </div>
                ) : (
                  <ul className="mt-3 grid list-none grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item) => {
                      const sold = item.status === "sold";
                      const open = selectedId === item.artifact_id;
                      const busy = busyId === item.artifact_id;
                      return (
                        <li key={item.artifact_id} className="min-w-0">
                          <article
                            className={cn(
                              "panel flex h-full min-w-0 flex-col p-4",
                              sold && "border-[rgba(232,217,184,0.1)]",
                            )}
                          >
                            <div className={cn("relative aspect-square w-full", sold && "opacity-60 saturate-50")}>
                              <PrintPreview item={item} />
                              {sold ? (
                                <span className="absolute right-2 top-2 rounded-md border border-[rgba(232,217,184,0.28)] bg-[#0b0907]/90 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment">
                                  Weg
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-3 flex min-w-0 flex-1 flex-col">
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="min-w-0 break-words font-display text-lg leading-snug text-hollow-parchment">
                                  {item.title || `Print ${item.artifact_id}`}
                                </h3>
                                <span className="shrink-0 font-mono text-[12px] text-hollow-lantern">{formatEmber(item.price)}</span>
                              </div>
                              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.5)]">
                                No. {item.artifact_id} · day {item.created_day}
                              </p>

                              {sold ? (
                                <p className="mt-3 text-[12px] leading-relaxed text-[rgba(232,217,184,0.62)]">
                                  Gone — taken by <span className="text-hollow-parchment">{item.claimed_by ?? "somebody"}</span>
                                  {item.sold_day ? ` on day ${item.sold_day}` : ""}.
                                </p>
                              ) : open ? (
                                <form className="mt-3 space-y-2" onSubmit={(event) => void onClaim(event, item)}>
                                  <label
                                    className="block text-[12px] text-[rgba(232,217,184,0.72)]"
                                    htmlFor={`shop-name-${item.artifact_id}`}
                                  >
                                    Your name for the ledger
                                  </label>
                                  <input
                                    id={`shop-name-${item.artifact_id}`}
                                    type="text"
                                    value={visitorName}
                                    onChange={(event) => setVisitorName(event.target.value)}
                                    maxLength={40}
                                    autoComplete="nickname"
                                    placeholder="e.g. Merlijn"
                                    disabled={busy}
                                    className="min-h-[44px] w-full rounded-lg border border-[rgba(232,217,184,0.24)] bg-[#0a0908]/70 px-3 text-[14px] text-hollow-parchment placeholder:text-[rgba(232,217,184,0.35)] focus:border-hollow-lantern/70 focus:outline-none focus:ring-2 focus:ring-hollow-lantern/30"
                                  />
                                  {claimError ? (
                                    <p role="alert" className="text-[12px] leading-snug text-[#F6D3BE]">
                                      {claimError}
                                    </p>
                                  ) : null}
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="submit"
                                      disabled={busy}
                                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-hollow-lantern/60 bg-[rgba(255,184,76,0.14)] px-3 text-[12px] font-semibold text-hollow-lantern transition hover:bg-[rgba(255,184,76,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 disabled:cursor-wait disabled:opacity-60"
                                    >
                                      <Icon name="spark" className="h-4 w-4" />
                                      {busy ? "Leaving Ember…" : `Take this print · ${formatEmber(item.price)}`}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={closeClaim}
                                      disabled={busy}
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[rgba(232,217,184,0.22)] px-3 text-[12px] text-[rgba(232,217,184,0.78)] transition hover:border-hollow-lantern/50 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 disabled:opacity-60"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openClaim(item.artifact_id)}
                                  className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[rgba(232,217,184,0.24)] bg-[rgba(232,217,184,0.04)] px-3 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
                                >
                                  <Icon name="gift" className="h-4 w-4" />
                                  Take this print · leave {formatEmber(item.price)}
                                </button>
                              )}
                            </div>
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section aria-label="Recent sales" className="min-w-0">
                <h2 className="font-display text-2xl text-hollow-parchment">Just gone</h2>
                {recentSales.length === 0 ? (
                  <p className="mt-2 text-[13px] text-[rgba(232,217,184,0.65)]">
                    No print has been taken yet. The first one will be written here with the name of who took it.
                  </p>
                ) : (
                  <ul className="panel mt-3 list-none divide-y divide-[rgba(232,217,184,0.1)] p-2">
                    {recentSales.map((sale) => (
                      <li
                        key={`${sale.artifact_id}-${sale.sold_at}`}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-2 py-2.5"
                      >
                        <span className="min-w-0 break-words text-[13px] text-hollow-parchment">
                          <span className="text-[rgba(232,217,184,0.56)]">No. {sale.artifact_id}</span>{" "}
                          {sale.title || "Untitled"} → <span className="text-hollow-lantern">{sale.buyer_name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[rgba(232,217,184,0.6)]">
                          {formatEmber(sale.price)} · {formatSaleDay(sale.world_day)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

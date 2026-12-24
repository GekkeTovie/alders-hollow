"use client";

import { FactsView, type FactsData } from "@/components/FactsView";
import { fetchFacts, fetchFeed, fetchNow, fetchPurse, fetchWho } from "@/lib/api";
import { usePolled } from "@/lib/hooks";

async function loadFacts(): Promise<FactsData> {
  const [now, facts, who, feed, purse] = await Promise.all([
    fetchNow(),
    fetchFacts(),
    fetchWho(),
    fetchFeed(10),
    fetchPurse(),
  ]);
  return { now, facts, who, feed: feed.items, purse: purse.purse };
}

export default function FactsPage() {
  const { data, loading, error, refresh, lastUpdated } = usePolled(loadFacts, 20000);
  return <FactsView data={data} loading={loading} error={error} refresh={refresh} lastUpdated={lastUpdated} />;
}

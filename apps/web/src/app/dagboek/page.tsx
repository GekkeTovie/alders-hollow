"use client";

import { DagboekView, type DagboekData } from "@/components/DagboekView";
import { fetchArtifacts } from "@/lib/api";
import { usePolled } from "@/lib/hooks";

async function loadDagboek(): Promise<DagboekData> {
  const [diary, compass] = await Promise.all([
    fetchArtifacts({ kind: "diary", limit: 30 }),
    fetchArtifacts({ kind: "compass", limit: 30 }),
  ]);
  return { diary: diary.items, compass: compass.items };
}

export default function DagboekPage() {
  const { data, loading, error, refresh, lastUpdated } = usePolled(loadDagboek, 60000);
  return (
    <DagboekView
      data={data}
      loading={loading}
      error={error}
      refresh={refresh}
      lastUpdated={lastUpdated}
    />
  );
}

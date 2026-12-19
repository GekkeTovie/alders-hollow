"use client";

import { BountyBoard } from "@/components/BountyBoard";
import { fetchBounties } from "@/lib/api";
import { usePolled } from "@/lib/hooks";

export default function BountiesPage() {
  const { data, loading, error, refresh } = usePolled(fetchBounties, 15000);
  return <BountyBoard data={data} loading={loading} error={error} refresh={refresh} />;
}

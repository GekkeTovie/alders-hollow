"use client";

import { BrainMriBoard } from "@/components/BrainMriView";
import { useBrainMri } from "@/lib/useBrainMri";

export default function BrainPage() {
  const state = useBrainMri();
  return (
    <div className="pb-20 pt-5 sm:pt-7">
      <BrainMriBoard state={state} />
    </div>
  );
}

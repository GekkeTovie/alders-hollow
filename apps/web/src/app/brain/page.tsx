"use client";

import { BrainMriBoard } from "@/components/BrainMriView";
import { useBrainMri } from "@/lib/useBrainMri";

export default function BrainPage() {
  const state = useBrainMri();
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <BrainMriBoard state={state} />
    </div>
  );
}

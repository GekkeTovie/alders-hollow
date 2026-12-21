"use client";

import { BrainMriBoard } from "@/components/BrainMriView";
import { CONTAINER, cn } from "@/components/Ui";
import { useBrainMri } from "@/lib/useBrainMri";

export default function BrainPage() {
  const state = useBrainMri();
  return (
    <div className="pb-24">
      <div className={cn(CONTAINER, "min-w-0 max-w-6xl pt-8 sm:pt-10")}>
        <BrainMriBoard state={state} />
      </div>
    </div>
  );
}

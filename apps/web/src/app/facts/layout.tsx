import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "How Alder works",
  description:
    "How Alder decides what he does: a language model chooses moves and reasons, needs and feelings are worked out every second, and the raw data is open to check.",
};

export default function FactsLayout({ children }: { children: ReactNode }) {
  return children;
}

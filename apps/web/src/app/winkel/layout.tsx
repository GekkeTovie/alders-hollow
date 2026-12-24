import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Winkel",
  description:
    "Alder's Winkel: one-of-one prints of his drawings, each paid into his purse toward a brass spyglass for The Roost.",
};

export default function WinkelLayout({ children }: { children: ReactNode }) {
  return children;
}

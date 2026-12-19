import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Wants",
};

export default function WantsLayout({ children }: { children: ReactNode }) {
  return children;
}

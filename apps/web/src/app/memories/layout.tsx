import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Memories",
};

export default function MemoriesLayout({ children }: { children: ReactNode }) {
  return children;
}

import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Brain MRI",
};

export default function BrainLayout({ children }: { children: ReactNode }) {
  return children;
}

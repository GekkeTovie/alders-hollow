import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Map",
  description:
    "A surveyor's plate of Alder's Hollow: bounds, lantern paths, inner rooms and every place where visitors can leave a favour.",
};

export default function MapLayout({ children }: { children: ReactNode }) {
  return children;
}

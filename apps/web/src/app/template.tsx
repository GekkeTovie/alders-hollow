import type { ReactNode } from "react";

/** Rustige route-overgang: alleen opacity en een kleine translate, gerespecteerd door reduced-motion. */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="route-enter min-w-0">{children}</div>;
}

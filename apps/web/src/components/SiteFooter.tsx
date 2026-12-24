"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "World" },
  { href: "/map", label: "Map" },
  { href: "/brain", label: "Brain MRI" },
  { href: "/memories", label: "Memories" },
  { href: "/wants", label: "Wants" },
  { href: "/bounties", label: "Bounties" },
  { href: "/winkel", label: "Winkel" },
  { href: "/dagboek", label: "Dagboek" },
  { href: "/facts", label: "How Alder works" },
  { href: "/admin", label: "Admin" },
  { href: "/developers", label: "Developers" },
];

export function SiteFooter() {
  const pathname = usePathname() || "/";
  if (pathname === "/") return null;

  return (
    <footer className="mt-auto border-t border-[rgba(232,217,184,0.16)] bg-[#0a0908]/90">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-7 sm:px-6 md:flex-row md:items-end md:justify-between lg:px-8">
        <div className="min-w-0">
          <p className="font-display text-lg text-hollow-parchment">Alder&apos;s Hollow</p>
          <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-[rgba(232,217,184,0.68)]">
            A quiet world at the edge of the internet. The simulation runs at 1 Hz on the server; the browser only sees the
            Hollow.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-1 text-[13px] text-[rgba(232,217,184,0.72)] md:items-end">
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-1 gap-y-0.5 md:justify-end">
            {LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-2 text-[13px] transition hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/70"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <p className="px-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.56)]">
            GekkeTovie · 24/7 · 1 Hz
          </p>
        </div>
      </div>
    </footer>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteFooter() {
  const pathname = usePathname() || "/";
  if (pathname === "/") return null;

  return (
    <footer className="mt-auto border-t border-white/10 bg-[#080c14]/80">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-8 sm:px-6 md:flex-row md:items-end md:justify-between lg:px-8">
        <div>
          <p className="font-display text-lg text-hollow-parchment">Alder&apos;s Hollow</p>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-white/45">
            A quiet world at the edge of the internet. The simulation runs at 1 Hz; the brain lives locally and the browser
            only sees the Hollow.
          </p>
        </div>
        <div className="flex flex-col gap-2 text-xs text-white/45 md:items-end">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/" className="transition hover:text-hollow-lantern">
              World
            </Link>
            <Link href="/brain" className="transition hover:text-hollow-lantern">
              Brain MRI
            </Link>
            <Link href="/memories" className="transition hover:text-hollow-lantern">
              Memories
            </Link>
            <Link href="/wants" className="transition hover:text-hollow-lantern">
              Wants
            </Link>
            <Link href="/bounties" className="transition hover:text-hollow-lantern">
              Bounties
            </Link>
            <Link href="/admin" className="transition hover:text-hollow-lantern">
              Admin
            </Link>
            <Link href="/developers" className="transition hover:text-hollow-lantern">
              Developers
            </Link>
          </div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/30">GekkeTovie · 24/7 · 1 Hz</p>
        </div>
      </div>
    </footer>
  );
}

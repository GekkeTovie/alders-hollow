"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "./Ui";

const NAV = [
  { href: "/", label: "World" },
  { href: "/brain", label: "Brain MRI" },
  { href: "/memories", label: "Memories" },
  { href: "/wants", label: "Wants" },
  { href: "/bounties", label: "Bounties" },
  { href: "/winkel", label: "Winkel" },
  { href: "/dagboek", label: "Dagboek" },
  { href: "/admin", label: "Admin" },
  { href: "/developers", label: "Developers" },
];

function OwlMark() {
  return (
    <svg viewBox="0 0 44 44" className="h-8 w-8 shrink-0" aria-hidden="true">
      <path d="M7 17.5 22 4l15 13.5-5.2 1.8H12.2L7 17.5Z" fill="#2C2E43" stroke="#D49B54" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M13.5 9.5 22 16l8.5-6.5" fill="none" stroke="#D49B54" strokeWidth="1" opacity="0.55" />
      <circle cx="22" cy="27" r="11.5" fill="#4A3B32" stroke="#D49B54" strokeWidth="1.4" />
      <circle cx="17.4" cy="25.2" r="2.2" fill="#FFB84C" />
      <circle cx="26.6" cy="25.2" r="2.2" fill="#FFB84C" />
      <circle cx="26.6" cy="25.2" r="4.3" fill="none" stroke="#FFB84C" strokeWidth="1.1" />
      <path d="M22 28.2 20.2 30.6 22 33l1.8-2.4L22 28.2Z" fill="#D49B54" />
      <path d="M15.5 34.2c2.2 2.4 4.2 3.4 6.5 3.4s4.3-1 6.5-3.4" fill="none" stroke="#D49B54" strokeWidth="1.1" opacity="0.65" strokeLinecap="round" />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname() || "/";

  // The home page is a full-viewport game screen with its own UI overlay.
  if (pathname === "/") return null;

  return (
    <header className="sticky top-0 z-50 border-b border-[rgba(232,217,184,0.16)] bg-[rgba(11,9,7,0.94)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-6 lg:px-8">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <Link
            href="/"
            className="flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/70"
          >
            <OwlMark />
            <span className="min-w-0">
              <span className="block truncate font-display text-[17px] leading-none tracking-tight text-hollow-parchment transition hover:text-hollow-lantern sm:text-xl">
                Alder&apos;s Hollow
              </span>
              <span className="mt-1 hidden text-[11px] uppercase tracking-[0.14em] text-[rgba(232,217,184,0.56)] sm:block">
                at the edge of the internet
              </span>
            </span>
          </Link>
          <span className="hidden shrink-0 items-center gap-1.5 rounded-md border border-[rgba(232,217,184,0.18)] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.62)] sm:inline-flex lg:hidden">
            <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
            24/7
          </span>
        </div>

        <nav
          aria-label="Main navigation"
          className="grid grid-cols-3 gap-1 sm:flex sm:flex-wrap sm:items-center lg:justify-end lg:flex-nowrap"
        >
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-[44px] min-w-0 items-center justify-center whitespace-nowrap rounded-md border px-2 text-[12px] leading-none transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/70 sm:px-3 sm:text-[13px]",
                  active
                    ? "border-hollow-lantern/45 bg-[rgba(255,184,76,0.1)] text-hollow-lantern"
                    : "border-transparent text-[rgba(232,217,184,0.72)] hover:border-[rgba(232,217,184,0.18)] hover:text-hollow-parchment",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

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
  { href: "/admin", label: "Admin" },
  { href: "/developers", label: "Developers" },
];

function OwlMark() {
  return (
    <svg viewBox="0 0 44 44" className="h-9 w-9 shrink-0" aria-hidden="true">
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
    <header className="sticky top-0 z-50 border-b border-white/10 bg-[#090d16]/90 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-6 lg:px-8">
        <div className="flex items-center justify-between gap-4">
          <Link href="/" className="group flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50">
            <OwlMark />
            <span className="min-w-0">
              <span className="block truncate font-display text-lg leading-none tracking-tight text-hollow-parchment transition group-hover:text-hollow-lantern sm:text-xl">
                Alder&apos;s Hollow
              </span>
              <span className="mt-1 hidden text-[10px] uppercase tracking-[0.2em] text-white/35 sm:block">
                at the edge of the internet
              </span>
            </span>
          </Link>
          <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.16em] text-white/40 sm:inline-flex lg:hidden">
            <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern/80" aria-hidden="true" />
            24/7
          </span>
        </div>

        <nav aria-label="Main navigation" className="-mx-1 flex flex-nowrap items-center gap-x-0.5 overflow-x-auto lg:justify-end lg:overflow-visible">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative shrink-0 whitespace-nowrap rounded-full px-2 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50 sm:px-3 sm:text-[13px]",
                  active ? "text-hollow-lantern" : "text-white/55 hover:text-hollow-parchment",
                )}
              >
                {item.label}
                {active ? (
                  <span className="absolute inset-x-2.5 -bottom-[1px] h-px bg-hollow-lantern sm:inset-x-3" aria-hidden="true" />
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><rect width="44" height="44" rx="10" fill="#0E131F"/><path d="M7 17.5 22 4l15 13.5-5.2 1.8H12.2L7 17.5Z" fill="#2C2E43" stroke="#D49B54" stroke-width="1.4"/><circle cx="22" cy="27" r="11.5" fill="#4A3B32" stroke="#D49B54" stroke-width="1.4"/><circle cx="17.4" cy="25.2" r="2.2" fill="#FFB84C"/><circle cx="26.6" cy="25.2" r="2.2" fill="#FFB84C"/><circle cx="26.6" cy="25.2" r="4.3" fill="none" stroke="#FFB84C" stroke-width="1.1"/><path d="M22 28.2 20.2 30.6 22 33l1.8-2.4L22 28.2Z" fill="#D49B54"/></svg>`;
const faviconUrl = `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`;

export const metadata: Metadata = {
  title: {
    default: "Alder's Hollow",
    template: "%s · Alder's Hollow",
  },
  description:
    "Alder's Hollow is a living 3D world at the edge of the internet, running 24/7. Meet Alder, a small alchemy owl with seven needs, in first person — leave a favour at any place in the Hollow, and see what he makes.",
  applicationName: "Alder's Hollow",
  authors: [{ name: "GekkeTovie" }],
  icons: {
    icon: [{ url: faviconUrl, type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070b13",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-[#070b13] font-body text-hollow-parchment antialiased">
        <SiteHeader />
        <main className="min-w-0 flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}

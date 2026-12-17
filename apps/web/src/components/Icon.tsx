import type { CSSProperties } from "react";

/**
 * Shared line icons and glyph symbols. Every category, effect and status uses
 * a distinct icon so color is never the only signal.
 */
export function Icon({
  name,
  className = "h-4 w-4",
  title,
  style,
}: {
  name: string;
  className?: string;
  title?: string;
  style?: CSSProperties;
}) {
  const common = {
    viewBox: "0 0 24 24",
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": title ? undefined : true,
    role: title ? ("img" as const) : undefined,
    style,
  };
  const inner = renderIcon(name);
  return (
    <svg {...common}>
      {title ? <title>{title}</title> : null}
      {inner}
    </svg>
  );
}

function renderIcon(name: string) {
  switch (name) {
    case "leaf":
      return (
        <>
          <path d="M5 19c1-7 6-12 14-13-1 8-5 13-12 13" />
          <path d="M5 19c3-5 6-8 10-10" opacity="0.65" />
        </>
      );
    case "cup":
      return (
        <>
          <path d="M5 9h11v6a4 4 0 01-4 4H9a4 4 0 01-4-4V9z" />
          <path d="M16 10h2a2.5 2.5 0 010 5h-2" />
          <path d="M8 5.5c.8-.8.8-1.7 0-2.5M12 5.5c.8-.8.8-1.7 0-2.5" opacity="0.7" />
        </>
      );
    case "flask":
      return (
        <>
          <path d="M9 3h6M10 3v5l-4.6 8.3A2.4 2.4 0 007.5 20h9a2.4 2.4 0 002.1-3.7L14 8V3" />
          <path d="M8 14h8" opacity="0.75" />
        </>
      );
    case "gear":
      return (
        <>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" />
        </>
      );
    case "feather":
      return (
        <>
          <path d="M19 5c-6 .5-10 4-12 11l-2 3 3-2c7-2 10.5-6 11-12z" />
          <path d="M7 17l7-7" opacity="0.65" />
        </>
      );
    case "mote":
      return (
        <>
          <path d="M12 3l3.5 9L12 21l-3.5-9L12 3z" />
          <path d="M12 8v8" opacity="0.6" />
        </>
      );
    case "drop":
      return (
        <>
          <path d="M12 3c3.5 4.4 6 7.6 6 10.6A6 6 0 016 13.6C6 10.6 8.5 7.4 12 3z" />
          <path d="M10 14.5c.4 1 1.2 1.6 2.3 1.7" opacity="0.65" />
        </>
      );
    case "cloud":
      return (
        <>
          <path d="M7 18h10a4 4 0 00.6-8 5.5 5.5 0 00-10.5 1.2A3.4 3.4 0 007 18z" />
        </>
      );
    case "star":
      return (
        <>
          <path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3z" />
        </>
      );
    case "ring":
      return (
        <>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2" opacity="0.7" />
        </>
      );
    case "stop":
      return (
        <>
          <path d="M8 3h8l5 5v8l-5 5H8l-5-5V8l5-5z" />
          <rect x="9" y="9" width="6" height="6" rx="0.8" />
        </>
      );
    case "spark":
      return (
        <>
          <path d="M12 2.5l2 7.5 7.5 2-7.5 2-2 7.5-2-7.5L2.5 12l7.5-2 2-7.5z" />
          <path d="M18.5 3.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" opacity="0.75" />
        </>
      );
    case "heart":
      return (
        <>
          <path d="M12 20s-7-4.4-7-9.4A3.9 3.9 0 0112 7.6 3.9 3.9 0 0119 10.6c0 5-7 9.4-7 9.4z" />
        </>
      );
    case "satchel":
      return (
        <>
          <path d="M4 9h16l-1.4 10H5.4L4 9z" />
          <path d="M8.5 9V7a3.5 3.5 0 017 0v2" />
          <path d="M9 13h6" opacity="0.65" />
        </>
      );
    case "shelf":
      return (
        <>
          <path d="M3 6h18M3 12h18M3 18h18" />
          <path d="M7 3v3M11 9v3M15 15v3" opacity="0.75" />
        </>
      );
    case "hammer":
      return (
        <>
          <path d="M4 20l8.5-8.5" />
          <path d="M11 7l3-3 6 6-3 3-6-6z" />
        </>
      );
    case "vending":
      return (
        <>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 7h8M8 11h4" />
          <rect x="14" y="14" width="3" height="4" rx="0.6" />
        </>
      );
    case "walk":
      return (
        <>
          <circle cx="13" cy="5" r="1.6" />
          <path d="M12 8l-2 5 3 2 1 5M10 13l-3 3M12 8l3 3 2 1" />
        </>
      );
    case "map":
      return (
        <>
          <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z" />
          <path d="M9 4v14M15 6v14" opacity="0.65" />
        </>
      );
    case "brain":
      return (
        <>
          <path d="M9.5 4.5A3 3 0 006.6 8 3.2 3.2 0 006 14a3 3 0 003.5 5c1.4 0 2.5-.9 2.5-2.3V6.8c0-1.3-1.1-2.3-2.5-2.3z" />
          <path d="M14.5 4.5A3 3 0 0117.4 8 3.2 3.2 0 0118 14a3 3 0 01-3.5 5c-1.4 0-2.5-.9-2.5-2.3V6.8c0-1.3 1.1-2.3 2.5-2.3z" />
        </>
      );
    case "book":
      return (
        <>
          <path d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 004 21.5v-16z" />
          <path d="M4 19a2.5 2.5 0 012.5-2.5H20" opacity="0.65" />
        </>
      );
    case "user":
      return (
        <>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M5 20a7 7 0 0114 0" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect x="3.5" y="5" width="17" height="15" rx="2" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </>
      );
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5" />
          <circle cx="12" cy="8" r="0.7" fill="currentColor" stroke="none" />
        </>
      );
    case "menu":
      return <path d="M4 6h16M4 12h16M4 18h16" />;
    case "help":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.4 9.5a2.7 2.7 0 015.2.8c0 1.6-2.4 1.9-2.4 3.6" />
          <circle cx="12" cy="17" r="0.75" fill="currentColor" stroke="none" />
        </>
      );
    case "log":
      return <path d="M4 6h16M4 12h11M4 18h14" />;
    case "stats":
      return <path d="M5 20V11M12 20V4M19 20V8" strokeWidth="2.2" />;
    case "eye":
      return (
        <>
          <path d="M2.5 12c1.7-4 5.4-6.5 9.5-6.5s7.8 2.5 9.5 6.5c-1.7 4-5.4 6.5-9.5 6.5S4.2 16 2.5 12z" />
          <circle cx="12" cy="12" r="2.8" />
        </>
      );
    case "eyeOff":
      return (
        <>
          <path d="M3 3l18 18M6.5 7.2C4.4 8.5 3.1 10.2 2.5 12c1.7 4 5.4 6.5 9.5 6.5 1.5 0 2.9-.3 4.1-.9M9.8 6c.7-.3 1.4-.5 2.2-.5 4.1 0 7.8 2.5 9.5 6.5-.6 1.4-1.5 2.7-2.7 3.7" />
        </>
      );
    case "expand":
      return <path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" />;
    case "collapse":
      return <path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6" />;
    case "zoomIn":
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6" />
        </>
      );
    case "zoomOut":
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L21 21M7.5 10.5h6" />
        </>
      );
    case "camera":
      return (
        <>
          <path d="M3 7h4l1.5-2.5h7L17 7h4v12H3V7z" />
          <circle cx="12" cy="13" r="3.2" />
        </>
      );
    case "close":
      return <path d="M5 5l14 14M19 5L5 19" />;
    case "gift":
    case "mail":
      return (
        <>
          <rect x="3.5" y="8" width="17" height="12" rx="2" />
          <path d="M3.5 8l8.5 6 8.5-6M12 8V4.5M9.5 4.5c0-1 2.5-1 2.5 3.5M14.5 4.5c0-1-2.5-1-2.5 3.5" />
        </>
      );
    case "chevronLeft":
      return <path d="M14.5 5.5L8 12l6.5 6.5" />;
    case "chevronRight":
      return <path d="M9.5 5.5L16 12l-6.5 6.5" />;
    case "refresh":
      return (
        <>
          <path d="M20 12a8 8 0 10-2.4 5.7" />
          <path d="M20 5v5h-5" />
        </>
      );
    case "check":
      return <path d="M4.5 12.5l5 5 10-11" />;
    case "alert":
      return (
        <>
          <path d="M12 3l9.5 17H2.5L12 3z" />
          <path d="M12 10v4.5" />
          <circle cx="12" cy="17.3" r="0.75" fill="currentColor" stroke="none" />
        </>
      );
    case "share":
      return (
        <>
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="17.5" cy="6" r="2.5" />
          <circle cx="17.5" cy="18" r="2.5" />
          <path d="M8.2 10.9l7-3.6M8.2 13.1l7 3.6" />
        </>
      );
    case "plus":
      return <path d="M12 5v14M5 12h14" />;
    case "lock":
      return (
        <>
          <rect x="5" y="10.5" width="14" height="10" rx="2" />
          <path d="M8.5 10.5V7.8a3.5 3.5 0 017 0v2.7" />
        </>
      );
    case "list":
      return (
        <>
          <path d="M8 6h13M8 12h13M8 18h13" />
          <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
        </>
      );
    case "moon":
      return <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />;
    case "sun":
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7" />
        </>
      );
    default:
      return (
        <>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="2.4" />
        </>
      );
  }
}

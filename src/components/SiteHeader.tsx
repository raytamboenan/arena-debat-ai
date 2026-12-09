"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Debat Baru", match: (p: string) => p === "/" },
  { href: "/history", label: "Riwayat", match: (p: string) => p.startsWith("/history") || p.startsWith("/debate") },
  { href: "/settings", label: "Kelola AI (API)", match: (p: string) => p.startsWith("/settings") },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const resetLanding = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("arena:reset-mode"));
    }
  };

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link href="/" className="brand" id="brand-home" onClick={resetLanding}>
          <span className="brand__mark" aria-hidden>
            <span />
            <span />
          </span>
          Arena Debat AI
          <small>v2</small>
        </Link>
        <nav className="nav" aria-label="Navigasi utama">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              id={`nav-${l.href.replace("/", "") || "new"}`}
              aria-current={l.match(pathname) ? "page" : undefined}
              onClick={l.href === "/" ? resetLanding : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

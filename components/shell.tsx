"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Icon } from "@/components/icon"

export function Shell({ company, sample }: { company: string; sample: boolean }) {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  if (path === "/") return null

  return (
    <header className={marketing ? "no-print market-bar" : "no-print border-b border-line"}>
      <div className="shell flex items-center justify-between py-4">
        <div className="row">
          <Link href="/" className="wordmark" aria-label="HarrierStone">
            <img src="/harrierstone-logo.png" alt="" className="logo" />
          </Link>
          {!marketing && (
            <span className="shell-company">
              {company}
              {sample && <span className="pill">Sample data</span>}
            </span>
          )}
        </div>
        {marketing ? null : (
          <nav className="flex items-center gap-5 text-sm" aria-label="Product">
            <Link href="/rollouts" className="text-muted hover:text-ink">
              Portfolio
            </Link>
            <Link href="/baseline" className="text-muted hover:text-ink">
              Baseline
            </Link>
            <Link href="/studies/new" className="text-muted hover:text-ink">
              New study
            </Link>
            <Link href="/settings" className="nav-icon-link" aria-label="Settings">
              <Icon name="settings" size={18} />
            </Link>
          </nav>
        )}
      </div>
    </header>
  )
}

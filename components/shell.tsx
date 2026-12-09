"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { signOut } from "@/app/access/actions"
import { Icon } from "@/components/icon"
import type { Session } from "@/lib/access-token"

export function Shell({ company, sample, session }: { company: string; sample: boolean; session: Session | null }) {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  const gate = path === "/access"
  if (path === "/" || gate) return null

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
              {session?.role === "guest" && session.name && <span className="pill">{session.name}</span>}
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
            {session?.role === "founder" && (
              <Link href="/access/invites" className="text-muted hover:text-ink">
                Invites
              </Link>
            )}
            {session && (
              <form action={signOut}>
                <button type="submit" className="text-sm text-muted hover:text-ink">
                  Sign out
                </button>
              </form>
            )}
          </nav>
        )}
      </div>
    </header>
  )
}

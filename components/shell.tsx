"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { signOut } from "@/app/access/actions"
import { Icon } from "@/components/icon"
import type { Session } from "@/lib/access-token"

export function Shell({ company, sample, session }: { company: string; sample: boolean; session: Session | null }) {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  const gate = path === "/access"
  if (path === "/" || gate) return null

  return (
    <header className={marketing ? "no-print market-bar" : "no-print product-bar"}>
      <div className={marketing ? "shell flex items-center justify-between py-4" : "product-bar-inner"}>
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
            <AccountMenu session={session} />
          </nav>
        )}
      </div>
    </header>
  )
}

function AccountMenu({ session }: { session: Session | null }) {
  const path = usePathname()
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const signedIn = session != null

  useEffect(() => {
    setOpen(false)
  }, [path])

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  if (!signedIn) {
    return (
      <Link href="/settings" className="nav-icon-link" aria-label="Settings">
        <Icon name="settings" size={18} />
      </Link>
    )
  }

  return (
    <div className="account-menu" ref={root}>
      <button
        type="button"
        className="nav-icon-link"
        aria-label="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="settings" size={18} />
      </button>
      {open && (
        <div className="account-menu-panel" role="menu">
          <Link href="/settings" role="menuitem" onClick={() => setOpen(false)}>
            Settings
          </Link>
          {session.role === "founder" && (
            <Link href="/access/invites" role="menuitem" onClick={() => setOpen(false)}>
              Invites
            </Link>
          )}
          <form action={signOut}>
            <button type="submit" role="menuitem">
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

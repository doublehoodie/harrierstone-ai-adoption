"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { switchCompany, viewSampleData } from "@/app/actions"
import { signOut } from "@/app/auth/actions"
import { Icon } from "@/components/icon"
import { ROLE_LABEL } from "@/lib/permissions"
import type { Role } from "@/lib/repo"

export type ShellViewer = { kind: "member"; email: string; admin: boolean } | { kind: "guest"; name: string | null } | null

export function Shell({
  company,
  sample,
  viewer,
  companies,
  companyId,
  role,
  paused = [],
}: {
  company: string
  sample: boolean
  viewer: ShellViewer
  companies: { id: string; name: string }[]
  companyId: string
  role: Role | null
  paused?: string[]
}) {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  const gate = path === "/access" || path === "/signin" || path.startsWith("/invite/")
  if (path === "/" || gate) return null

  return (
    <>
    <header className={marketing ? "no-print market-bar" : "no-print product-bar"}>
      <div className={marketing ? "shell flex items-center justify-between py-4" : "product-bar-inner"}>
        <div className="row">
          <Link href="/" className="wordmark" aria-label="HarrierStone">
            <img src="/harrierstone-logo.png" alt="" className="logo" />
          </Link>
          {!marketing &&
            (viewer?.kind === "member" ? (
              <CompanySwitcher company={company} sample={sample} companies={companies} companyId={companyId} role={role} />
            ) : (
              <span className="shell-company">
                {company}
                {sample && <span className="pill">Sample data</span>}
                {viewer?.kind === "guest" && viewer.name && <span className="pill">{viewer.name}</span>}
              </span>
            ))}
        </div>
        {marketing ? null : (
          <nav className="flex items-center gap-5 text-sm" aria-label="Product">
            <Link href="/rollouts" className="text-muted hover:text-ink">
              Portfolio
            </Link>
            <Link href="/data" className="text-muted hover:text-ink">
              Data
            </Link>
            <AccountMenu viewer={viewer} />
          </nav>
        )}
      </div>
    </header>
    {!marketing && paused.length > 0 && (
      <p className="paused-bar no-print" role="status">
        {paused.length === 1 ? `${paused[0]}'s` : `${paused.join(", ")}:`} access to HarrierStone is paused. Your data is kept. Contact HarrierStone to restore access.
      </p>
    )}
    </>
  )
}

function useMenu() {
  const path = usePathname()
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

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

  return { root, open, setOpen }
}

/** The company in view, and a menu to move between the member's companies and the Sample company. */
function CompanySwitcher({
  company,
  sample,
  companies,
  companyId,
  role,
}: {
  company: string
  sample: boolean
  companies: { id: string; name: string }[]
  companyId: string
  role: Role | null
}) {
  const router = useRouter()
  const { root, open, setOpen } = useMenu()
  const [pending, start] = useTransition()

  function go(work: () => Promise<{ ok: boolean }>) {
    setOpen(false)
    start(async () => {
      const result = await work()
      if (result.ok) {
        router.push("/rollouts")
        router.refresh()
      }
    })
  }

  return (
    <div className="account-menu" ref={root}>
      <button type="button" className="shell-company shell-company-button" aria-haspopup="menu" aria-expanded={open} disabled={pending} onClick={() => setOpen((value) => !value)}>
        {company}
        {sample && <span className="pill">Sample data</span>}
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="account-menu-panel account-menu-left" role="menu">
          {role && !sample && <span className="account-menu-note">Your role: {ROLE_LABEL[role]}</span>}
          {companies.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={!sample && item.id === companyId}
              onClick={() => go(() => switchCompany(item.id))}
            >
              {item.name}
            </button>
          ))}
          <button type="button" role="menuitemradio" aria-checked={sample} onClick={() => go(() => viewSampleData(true))}>
            Sample company
          </button>
        </div>
      )}
    </div>
  )
}

function AccountMenu({ viewer }: { viewer: ShellViewer }) {
  const { root, open, setOpen } = useMenu()
  const signedIn = viewer != null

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
          {viewer.kind === "member" && <span className="account-menu-note">{viewer.email}</span>}
          {viewer.kind === "member" && viewer.admin && (
            <Link href="/admin" role="menuitem" onClick={() => setOpen(false)}>
              Admin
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

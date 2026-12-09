"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

const OPTIONS = [
  { id: "all", label: "All" },
  { id: "never", label: "Never studied" },
  { id: "live", label: "Study live" },
  { id: "ended", label: "Ended" },
] as const

export function PortfolioFilters({ filter }: { filter: "all" | "never" | "live" | "ended" }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const current = OPTIONS.find((item) => item.id === filter) ?? OPTIONS[0]

  function choose(id: (typeof OPTIONS)[number]["id"]) {
    setOpen(false)
    router.push(id === "all" ? "/rollouts" : `/rollouts?filter=${id}`)
  }

  return (
    <div className="portfolio-filters">
      <button
        type="button"
        className="btn btn-ghost portfolio-filter-trigger"
        aria-expanded={open}
        aria-controls="portfolio-filter-list"
        onClick={() => setOpen((value) => !value)}
      >
        Status: {current.label}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div id="portfolio-filter-list" className="portfolio-filter-menu" role="listbox" aria-label="Study status">
          {OPTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === filter}
              className={item.id === filter ? "on" : undefined}
              onClick={() => choose(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

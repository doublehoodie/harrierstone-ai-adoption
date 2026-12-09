"use client"

import { useState } from "react"
import { StreamChart, type StreamSeriesPoint } from "@/components/stream-chart"
import { formatPct, formatValue } from "@/lib/format"

export function StreamLiveBlock({
  functionLabel,
  name,
  meta,
  definitionLine,
  series,
  unit,
  latestUse,
  defaultOpen = true,
}: {
  functionLabel: string
  name: string
  meta: string
  definitionLine: string
  series: StreamSeriesPoint[]
  unit: string
  latestUse: { id: string; name: string; headcount: number; useShare: number | null; value: number | null }[]
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section className="card stack stream-live-block">
      <div className="stream-live-head">
        <div className="min-w-0">
          <p className="kicker">{functionLabel} · live</p>
          <h2 className="font-semibold">{name}</h2>
          <p className="text-sm text-muted">{meta}</p>
        </div>
        <button
          type="button"
          className={open ? "stream-collapse" : "stream-collapse is-closed"}
          aria-expanded={open}
          aria-label={open ? `Collapse ${name}` : `Expand ${name}`}
          onClick={() => setOpen((value) => !value)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>

      {open && (
        <div className="stack" style={{ gap: "1rem" }}>
          <p className="text-sm">{definitionLine}</p>
          <StreamChart series={series} unit={unit} label={`${name} weekly outcomes`} />
          <div className="grid-2">
            {latestUse.map((row) => (
              <div key={row.id} className="stack" style={{ gap: "0.25rem" }}>
                <p className="font-semibold">{row.name}</p>
                <p className="text-sm">
                  Latest: {row.value == null ? "—" : `${formatValue(row.value, unit)}${unit ? ` ${unit}` : ""}`}
                </p>
                <p className="text-sm text-muted">
                  Use: {row.useShare == null ? "Not on file" : formatPct(row.useShare)} · {row.headcount} people
                </p>
                {row.useShare != null && (
                  <div className="stream-use-meter" aria-hidden>
                    <span style={{ width: `${Math.max(0, Math.min(100, row.useShare * 100))}%` }} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

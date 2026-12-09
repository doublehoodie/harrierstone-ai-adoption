"use client"

import { useState } from "react"
import { StreamChart, streamColor, type StreamSeriesPoint } from "@/components/stream-chart"
import { formatPct, formatValue } from "@/lib/format"

export function StreamBoard({
  series,
  unit,
  label,
  latest,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
  latest: { id: string; name: string; headcount: number; useShare: number | null; value: number | null }[]
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const order = new Map(latest.map((row, index) => [row.id, index]))
  const shown = selectedId ? latest.filter((row) => row.id === selectedId) : latest

  function select(teamId: string) {
    setSelectedId((current) => (current === teamId ? null : teamId))
  }

  return (
    <>
      <StreamChart series={series} unit={unit} label={label} selectedId={selectedId} onSelect={select} />
      <div className="grid-2">
        {shown.map((row) => {
          const color = streamColor(order.get(row.id) ?? 0)
          return (
            <div key={row.id} className="stack" style={{ gap: "0.25rem" }}>
              <p className="font-semibold" style={{ color }}>
                {row.name}
              </p>
              <p className="text-sm">Latest: {row.value == null ? "—" : `${formatValue(row.value, unit)}${unit ? ` ${unit}` : ""}`}</p>
              <p className="text-sm text-muted">
                Use: {row.useShare == null ? "Not on file" : formatPct(row.useShare)} · {row.headcount} people
              </p>
              {row.useShare != null && (
                <div className="stream-use-meter" aria-hidden>
                  <span style={{ width: `${Math.max(0, Math.min(100, row.useShare * 100))}%`, background: color }} />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

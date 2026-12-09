"use client"

import { useState } from "react"
import { StreamChart, streamColor, type StreamSeriesPoint } from "@/components/stream-chart"
import { formatPct, formatValue } from "@/lib/format"

export type StreamTeamRow = {
  id: string
  name: string
  headcount: number
  waiting: boolean
  useShare: number | null
  value: number | null
}

export function StreamBoard({
  series,
  unit,
  label,
  tool,
  bar,
  marker,
  teams,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
  tool: string
  bar: number
  marker: { period: string; label: string } | null
  teams: StreamTeamRow[]
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const order = new Map(teams.map((row, index) => [row.id, index]))
  const shown = selectedId ? teams.filter((row) => row.id === selectedId) : teams

  function select(teamId: string) {
    setSelectedId((current) => (current === teamId ? null : teamId))
  }

  return (
    <>
      <StreamChart
        series={series}
        lines={teams.map((row) => ({ id: row.id, name: row.name, waiting: row.waiting }))}
        unit={unit}
        label={label}
        marker={marker}
        selectedId={selectedId}
        onSelect={select}
      />
      <div className="grid-2">
        {shown.map((row) => {
          const color = streamColor(order.get(row.id) ?? 0)
          return (
            <div key={row.id} className="stack" style={{ gap: "0.25rem" }}>
              <p className="text-sm">
                <span className="font-semibold" style={{ color }}>
                  {row.name}
                </span>{" "}
                · {row.headcount} people ·{" "}
                {row.waiting
                  ? "waits"
                  : `${tool} use ${row.useShare == null ? "not on file" : formatPct(row.useShare)} (bar ${formatPct(bar)})`}
              </p>
              <p className="text-sm text-muted">
                Last week: {row.value == null ? "—" : `${formatValue(row.value, unit)}${unit ? ` ${unit}` : ""}`}
              </p>
              {!row.waiting && row.useShare != null && (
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

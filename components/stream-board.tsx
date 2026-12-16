"use client"

import { useState } from "react"
import { StreamChart, teamColor, type StreamSeriesPoint } from "@/components/stream-chart"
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
  useLabel,
  bar,
  marker,
  teams,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
  useLabel: string
  bar: number
  marker: { period: string; label: string } | null
  teams: StreamTeamRow[]
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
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
      <div className="table-scroll">
        <table className="data stream-teams">
          <thead>
            <tr>
              <th>Team</th>
              <th className="num">People</th>
              <th>
                {useLabel} (bar {formatPct(bar)})
              </th>
              <th className="num">Last week</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              return (
                <tr key={row.id}>
                  <td className="font-semibold">
                    <span className="stream-team-swatch" style={{ background: teamColor(teams.indexOf(row)) }} aria-hidden />
                    {row.name}
                  </td>
                  <td className="num">{row.headcount}</td>
                  <td>
                    {row.waiting ? (
                      <span className="pill">Waiting</span>
                    ) : row.useShare == null ? (
                      <span className="text-muted">No use yet for this week.</span>
                    ) : (
                      <div className="stream-use-cell">
                        <span className="num">{formatPct(row.useShare)}</span>
                        <div className="stream-use-meter" aria-hidden>
                          <span style={{ width: `${Math.max(0, Math.min(100, row.useShare * 100))}%` }} />
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="num">{row.value == null ? "No outcome yet for this week." : `${formatValue(row.value, unit)}${unit && unit !== "share" && unit !== "score" && unit !== "dollars" ? ` ${unit}` : ""}`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

"use client"

import { shortDate } from "@/lib/dates"
import { formatValue } from "@/lib/format"

const COLORS = ["#1c1916", "#0e5c54", "#9d4328", "#243a55", "#6a6258", "#8a6a2f"]

export function streamColor(index: number): string {
  return COLORS[index % COLORS.length]
}

export type StreamSeriesPoint = {
  period: string
  teams: { id: string; name: string; value: number }[]
}

/** Live weekly series. Legend and lines select a team. */
export function StreamChart({
  series,
  unit,
  label,
  selectedId,
  onSelect,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
  selectedId: string | null
  onSelect: (teamId: string) => void
}) {
  if (series.length < 2) return <p className="text-sm text-muted">Not enough weeks on the stream yet.</p>

  const width = 720
  const height = 240
  const pad = { l: 48, r: 12, t: 16, b: 36 }
  const values = series.flatMap((point) => point.teams.map((team) => team.value))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || Math.abs(max) || 1
  const yMin = min - span * 0.12
  const yMax = max + span * 0.12
  const y = (value: number) => pad.t + (1 - (value - yMin) / (yMax - yMin)) * (height - pad.t - pad.b)
  const x = (index: number) => pad.l + (index / (series.length - 1)) * (width - pad.l - pad.r)
  const ticks = [yMax, (yMax + yMin) / 2, yMin]
  const teamIds = [...new Set(series.flatMap((point) => point.teams.map((team) => team.id)))]
  const names = new Map<string, string>()
  for (const point of series) {
    for (const team of point.teams) names.set(team.id, team.name)
  }

  return (
    <div className="stack" style={{ gap: "0.55rem" }}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} stroke="#e0d8ca" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#6a6258">
              {formatValue(tick, unit)}
            </text>
          </g>
        ))}
        {teamIds.map((teamId, colorIndex) => {
          let path = ""
          let drawing = false
          series.forEach((point, index) => {
            const row = point.teams.find((team) => team.id === teamId)
            if (!row) {
              drawing = false
              return
            }
            path += `${drawing ? "L" : "M"}${x(index).toFixed(1)},${y(row.value).toFixed(1)} `
            drawing = true
          })
          if (!path.trim()) return null
          const active = selectedId == null || selectedId === teamId
          return (
            <path
              key={teamId}
              d={path.trim()}
              fill="none"
              stroke={streamColor(colorIndex)}
              strokeWidth={selectedId === teamId ? 3.2 : 2.2}
              opacity={active ? 1 : 0.28}
              style={{ cursor: "pointer" }}
              onClick={() => onSelect(teamId)}
            />
          )
        })}
        <text x={pad.l} y={height - 8} fontSize="11" fill="#6a6258">
          {shortDate(series[0].period)}
        </text>
        <text x={width - pad.r} y={height - 8} textAnchor="end" fontSize="11" fill="#6a6258">
          {shortDate(series[series.length - 1].period)}
        </text>
      </svg>
      <div className="row" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
        {teamIds.map((teamId, colorIndex) => {
          const color = streamColor(colorIndex)
          const on = selectedId === teamId
          return (
            <button
              key={teamId}
              type="button"
              className={on ? "stream-legend on" : "stream-legend"}
              style={{ color }}
              aria-pressed={on}
              onClick={() => onSelect(teamId)}
            >
              <span aria-hidden style={{ width: 12, height: 3, background: color, display: "inline-block" }} />
              {names.get(teamId) ?? teamId}
            </button>
          )
        })}
      </div>
    </div>
  )
}

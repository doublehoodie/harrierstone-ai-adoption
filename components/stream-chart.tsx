"use client"

import { shortDate } from "@/lib/dates"
import { formatValue } from "@/lib/format"

const COLORS = ["#1c1916", "#0e5c54", "#9d4328", "#243a55", "#6a6258", "#8a6a2f"]

export function streamColor(index: number): string {
  return COLORS[index % COLORS.length]
}

export type StreamSeriesPoint = {
  period: string
  teams: { id: string; value: number }[]
}

export type StreamLine = { id: string; name: string; waiting: boolean }

/** Live weekly series. First-wave teams are solid, waiting teams dashed. Legend and lines select a team. */
export function StreamChart({
  series,
  lines,
  unit,
  label,
  marker,
  selectedId,
  onSelect,
}: {
  series: StreamSeriesPoint[]
  lines: StreamLine[]
  unit: string
  label: string
  marker: { period: string; label: string } | null
  selectedId: string | null
  onSelect: (teamId: string) => void
}) {
  if (series.length < 2) return <p className="text-sm text-muted">Not enough weeks on the stream yet.</p>

  const width = 720
  const height = 250
  const pad = { l: 52, r: 12, t: 26, b: 36 }
  const values = series.flatMap((point) => point.teams.map((team) => team.value))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const floorSpan = Math.abs(mean) * 0.15 || 1
  const edge = (max - min) * 0.08
  const yMin = Math.min(min - edge, mean - floorSpan)
  const yMax = Math.max(max + edge, mean + floorSpan)
  const y = (value: number) => pad.t + (1 - (value - yMin) / (yMax - yMin)) * (height - pad.t - pad.b)
  const x = (index: number) => pad.l + (index / (series.length - 1)) * (width - pad.l - pad.r)
  const ticks = [yMax, (yMax + yMin) / 2, yMin]
  const markerIndex = marker ? series.findIndex((point) => point.period >= marker.period) : -1
  const markerX = markerIndex >= 0 ? x(markerIndex) : null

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
        {marker && markerX != null && (
          <g>
            <line x1={markerX} x2={markerX} y1={pad.t - 6} y2={height - pad.b} stroke="#1c1916" strokeDasharray="2 3" />
            <text
              x={markerX + (markerX > width * 0.7 ? -6 : 6)}
              y={pad.t - 10}
              textAnchor={markerX > width * 0.7 ? "end" : "start"}
              fontSize="11"
              fill="#1c1916"
            >
              {marker.label}
            </text>
          </g>
        )}
        {lines.map((line, colorIndex) => {
          let path = ""
          let drawing = false
          series.forEach((point, index) => {
            const row = point.teams.find((team) => team.id === line.id)
            if (!row) {
              drawing = false
              return
            }
            path += `${drawing ? "L" : "M"}${x(index).toFixed(1)},${y(row.value).toFixed(1)} `
            drawing = true
          })
          if (!path.trim()) return null
          const active = selectedId == null || selectedId === line.id
          return (
            <path
              key={line.id}
              d={path.trim()}
              fill="none"
              stroke={streamColor(colorIndex)}
              strokeWidth={selectedId === line.id ? 3.2 : 2.2}
              strokeDasharray={line.waiting ? "6 4" : undefined}
              opacity={active ? 1 : 0.28}
              style={{ cursor: "pointer" }}
              onClick={() => onSelect(line.id)}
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
        {lines.map((line, colorIndex) => {
          const color = streamColor(colorIndex)
          const on = selectedId === line.id
          return (
            <button
              key={line.id}
              type="button"
              className={on ? "stream-legend on" : "stream-legend"}
              style={{ color }}
              aria-pressed={on}
              onClick={() => onSelect(line.id)}
            >
              <svg aria-hidden width="16" height="4">
                <line x1="0" x2="16" y1="2" y2="2" stroke={color} strokeWidth="3" strokeDasharray={line.waiting ? "4 3" : undefined} />
              </svg>
              {line.name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

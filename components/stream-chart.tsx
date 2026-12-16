"use client"

import { useState } from "react"
import { addDays, shortDate } from "@/lib/dates"
import { DOTS, INK, LegendLine } from "@/components/charts"
import { axisTick } from "@/lib/format"

export type StreamSeriesPoint = {
  period: string
  teams: { id: string; value: number }[]
}

export type StreamLine = { id: string; name: string; waiting: boolean }

/**
 * Team colors, in a fixed order checked for color-blind separation (dataviz palette slots 1 to 6).
 * A team keeps its color by its place in the stream's team list, so selecting one never repaints the others.
 * Waiting teams stay dotted, so color is never the only difference.
 */
export const TEAM_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"]

export function teamColor(index: number): string {
  return TEAM_COLORS[index % TEAM_COLORS.length]
}

/** Weekly series by team, each team in its own color; teams that wait are dotted. Legend and lines select a team. */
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
  const [lastWeekOpen, setLastWeekOpen] = useState(false)
  if (series.length < 2) return <p className="text-sm text-muted">Not enough weeks on the stream yet.</p>

  const width = 720
  const height = 250
  const pad = { l: 88, r: 12, t: 26, b: 36 }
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
  const lastWeek = series[series.length - 1].period
  const lastX = x(series.length - 1)
  const lastWeekDates = `${shortDate(lastWeek).replace(/, \d{4}$/, "")} to ${shortDate(addDays(lastWeek, 6))}`

  return (
    <div className="stack" style={{ gap: "0.55rem" }}>
      <div className="stream-chart-frame">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} stroke="#e4e4e4" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#5f5f5f">
              {axisTick(tick, unit)}
            </text>
          </g>
        ))}
        {marker && markerX != null && (
          <g>
            <line x1={markerX} x2={markerX} y1={pad.t - 6} y2={height - pad.b} stroke={INK} strokeWidth="2" strokeDasharray={DOTS} strokeLinecap="round" />
            <text
              x={markerX + (markerX > width * 0.7 ? -6 : 6)}
              y={pad.t - 10}
              textAnchor={markerX > width * 0.7 ? "end" : "start"}
              fontSize="11"
              fill={INK}
            >
              {marker.label}
            </text>
          </g>
        )}
        <line x1={lastX} x2={lastX} y1={pad.t - 6} y2={height - pad.b} stroke="#5f5f5f" strokeWidth="1.5" strokeDasharray="2 4" strokeLinecap="round" />
        {lines.map((line, lineIndex) => {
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
              stroke={teamColor(lineIndex)}
              strokeWidth={selectedId === line.id ? 3.4 : line.waiting ? 2.6 : 2.2}
              strokeDasharray={line.waiting ? DOTS : undefined}
              strokeLinecap="round"
              opacity={active ? 1 : 0.2}
              style={{ cursor: "pointer" }}
              onClick={() => onSelect(line.id)}
            />
          )
        })}
        <text x={pad.l} y={height - 8} fontSize="11" fill="#5f5f5f">
          {shortDate(series[0].period)}
        </text>
        <text x={width - pad.r} y={height - 8} textAnchor="end" fontSize="11" fill="#5f5f5f">
          {shortDate(series[series.length - 1].period)}
        </text>
        <rect
          x={lastX - 10}
          y={pad.t - 6}
          width={20}
          height={height - pad.b - pad.t + 6}
          fill="transparent"
          tabIndex={0}
          role="button"
          aria-label={`Last week: ${lastWeekDates}`}
          style={{ cursor: "default", outline: "none" }}
          onMouseEnter={() => setLastWeekOpen(true)}
          onMouseLeave={() => setLastWeekOpen(false)}
          onFocus={() => setLastWeekOpen(true)}
          onBlur={() => setLastWeekOpen(false)}
        />
      </svg>
      {lastWeekOpen && (
        <div className="stream-chart-tip" role="tooltip" style={{ right: `${((width - lastX) / width) * 100}%`, top: `${((pad.t - 6) / height) * 100}%` }}>
          <strong>Last week</strong>
          <span>{lastWeekDates}</span>
          <span className="text-muted">The Last week column shows each team&apos;s value for this week.</span>
        </div>
      )}
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
        {lines.map((line, lineIndex) => {
          const on = selectedId === line.id
          return (
            <button
              key={line.id}
              type="button"
              className={on ? "stream-legend on" : "stream-legend"}
              aria-pressed={on}
              onClick={() => onSelect(line.id)}
            >
              <LegendLine dotted={line.waiting} color={teamColor(lineIndex)} />
              {line.name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

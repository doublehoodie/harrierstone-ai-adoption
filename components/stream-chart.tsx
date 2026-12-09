"use client"

import { useMemo, useState } from "react"
import { shortDate } from "@/lib/dates"
import { formatValue } from "@/lib/format"

const COLORS = ["#1c1916", "#0e5c54", "#9d4328", "#243a55", "#6a6258", "#8a6a2f"]

export type StreamSeriesPoint = {
  period: string
  teams: { id: string; name: string; value: number }[]
}

/** Live weekly series for an always-on baseline stream — zoomable window and adjustable height. */
export function StreamChart({
  series,
  unit,
  label,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
}) {
  const allTeamIds = useMemo(() => [...new Set(series.flatMap((point) => point.teams.map((team) => team.id)))], [series])
  const names = useMemo(() => {
    const map = new Map<string, string>()
    for (const point of series) {
      for (const team of point.teams) map.set(team.id, team.name)
    }
    return map
  }, [series])

  const [windowWeeks, setWindowWeeks] = useState(() => Math.min(12, Math.max(4, series.length)))
  const [offset, setOffset] = useState(0) // 0 = show most recent window
  const [height, setHeight] = useState(240)
  const [hidden, setHidden] = useState<Record<string, boolean>>({})

  if (series.length < 2) return <p className="text-sm text-muted">Not enough weeks on the stream yet.</p>

  const maxWindow = series.length
  const clampedWindow = Math.min(maxWindow, Math.max(2, windowWeeks))
  const maxOffset = Math.max(0, series.length - clampedWindow)
  const clampedOffset = Math.min(maxOffset, Math.max(0, offset))
  const end = series.length - clampedOffset
  const start = Math.max(0, end - clampedWindow)
  const visible = series.slice(start, end)
  const visibleTeams = allTeamIds.filter((id) => !hidden[id])

  const width = 720
  const pad = { l: 48, r: 12, t: 16, b: 36 }
  const values = visible.flatMap((point) =>
    point.teams.filter((team) => !hidden[team.id]).map((team) => team.value),
  )
  const min = values.length ? Math.min(...values) : 0
  const max = values.length ? Math.max(...values) : 1
  const span = max - min || Math.abs(max) || 1
  const yMin = min - span * 0.12
  const yMax = max + span * 0.12
  const y = (value: number) => pad.t + (1 - (value - yMin) / (yMax - yMin)) * (height - pad.t - pad.b)
  const x = (index: number) =>
    visible.length <= 1 ? pad.l : pad.l + (index / (visible.length - 1)) * (width - pad.l - pad.r)
  const ticks = [yMax, (yMax + yMin) / 2, yMin]

  function zoomIn() {
    setWindowWeeks((n) => Math.max(2, n - 2))
    setOffset(0)
  }
  function zoomOut() {
    setWindowWeeks((n) => Math.min(maxWindow, n + 2))
  }
  function panOlder() {
    setOffset((n) => Math.min(maxOffset, n + Math.max(1, Math.floor(clampedWindow / 4))))
  }
  function panNewer() {
    setOffset((n) => Math.max(0, n - Math.max(1, Math.floor(clampedWindow / 4))))
  }

  return (
    <div className="stack stream-chart" style={{ gap: "0.65rem" }}>
      <div className="row stream-chart-tools no-print" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
        <button type="button" className="btn btn-ghost" onClick={zoomIn} disabled={clampedWindow <= 2}>
          Zoom in
        </button>
        <button type="button" className="btn btn-ghost" onClick={zoomOut} disabled={clampedWindow >= maxWindow}>
          Zoom out
        </button>
        <button type="button" className="btn btn-ghost" onClick={panOlder} disabled={clampedOffset >= maxOffset}>
          Older
        </button>
        <button type="button" className="btn btn-ghost" onClick={panNewer} disabled={clampedOffset <= 0}>
          Newer
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => { setWindowWeeks(Math.min(12, maxWindow)); setOffset(0) }}>
          Reset
        </button>
        <label className="stream-chart-slider">
          <span>Weeks</span>
          <input
            type="range"
            min={2}
            max={maxWindow}
            value={clampedWindow}
            onChange={(event) => {
              setWindowWeeks(Number(event.target.value))
              setOffset(0)
            }}
          />
          <span>{clampedWindow}</span>
        </label>
        <label className="stream-chart-slider">
          <span>Height</span>
          <input
            type="range"
            min={180}
            max={420}
            step={20}
            value={height}
            onChange={(event) => setHeight(Number(event.target.value))}
          />
        </label>
      </div>

      <p className="text-sm text-muted">
        Showing {shortDate(visible[0].period)} – {shortDate(visible[visible.length - 1].period)}
        {clampedOffset > 0 ? " (panned)" : ""}
      </p>

      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} stroke="#e0d8ca" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#6a6258">
              {formatValue(tick, unit)}
            </text>
          </g>
        ))}
        {visibleTeams.map((teamId) => {
          const colorIndex = allTeamIds.indexOf(teamId)
          let path = ""
          let drawing = false
          visible.forEach((point, index) => {
            const row = point.teams.find((team) => team.id === teamId)
            if (!row) {
              drawing = false
              return
            }
            path += `${drawing ? "L" : "M"}${x(index).toFixed(1)},${y(row.value).toFixed(1)} `
            drawing = true
          })
          if (!path.trim()) return null
          return (
            <path
              key={teamId}
              d={path.trim()}
              fill="none"
              stroke={COLORS[colorIndex % COLORS.length]}
              strokeWidth="2.2"
            />
          )
        })}
        <text x={pad.l} y={height - 8} fontSize="11" fill="#6a6258">
          {shortDate(visible[0].period)}
        </text>
        <text x={width - pad.r} y={height - 8} textAnchor="end" fontSize="11" fill="#6a6258">
          {shortDate(visible[visible.length - 1].period)}
        </text>
      </svg>

      <div className="row" style={{ flexWrap: "wrap", gap: "0.55rem" }}>
        {allTeamIds.map((teamId, colorIndex) => {
          const on = !hidden[teamId]
          return (
            <button
              key={teamId}
              type="button"
              className={on ? "stream-team-chip on" : "stream-team-chip"}
              onClick={() => setHidden((prev) => ({ ...prev, [teamId]: !prev[teamId] }))}
              aria-pressed={on}
            >
              <span
                aria-hidden
                style={{
                  width: 12,
                  height: 3,
                  background: on ? COLORS[colorIndex % COLORS.length] : "#c9c5bc",
                  display: "inline-block",
                }}
              />
              {names.get(teamId) ?? teamId}
            </button>
          )
        })}
      </div>
    </div>
  )
}

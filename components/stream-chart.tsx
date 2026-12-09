"use client"

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { shortDate } from "@/lib/dates"
import { formatValue } from "@/lib/format"

const COLORS = ["#1c1916", "#0e5c54", "#9d4328", "#243a55", "#6a6258", "#8a6a2f"]

export type StreamSeriesPoint = {
  period: string
  teams: { id: string; name: string; value: number }[]
}

/** Weekly stream chart. Scroll to zoom and drag to pan, the same way as the study canvas. */
export function StreamChart({
  series,
  unit,
  label,
}: {
  series: StreamSeriesPoint[]
  unit: string
  label: string
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const viewRef = useRef(view)
  viewRef.current = view

  const names = useMemo(() => {
    const map = new Map<string, string>()
    for (const point of series) {
      for (const team of point.teams) map.set(team.id, team.name)
    }
    return map
  }, [series])
  const teamIds = useMemo(() => [...names.keys()], [names])

  useEffect(() => {
    const node = viewport.current
    if (!node) return
    function onWheel(event: WheelEvent) {
      event.preventDefault()
      const rect = node!.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      const current = viewRef.current
      const nextK = Math.min(4, Math.max(0.5, current.k * (event.deltaY < 0 ? 1.08 : 0.92)))
      const ratio = nextK / current.k
      setView({
        k: nextK,
        x: px - (px - current.x) * ratio,
        y: py - (py - current.y) * ratio,
      })
    }
    node.addEventListener("wheel", onWheel, { passive: false })
    return () => node.removeEventListener("wheel", onWheel)
  }, [])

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

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const startX = event.clientX
    const startY = event.clientY
    const origin = viewRef.current
    event.currentTarget.setPointerCapture(event.pointerId)
    function move(ev: PointerEvent) {
      setView({ ...origin, x: origin.x + (ev.clientX - startX), y: origin.y + (ev.clientY - startY) })
    }
    function up(ev: PointerEvent) {
      event.currentTarget.releasePointerCapture(ev.pointerId)
      event.currentTarget.removeEventListener("pointermove", move)
      event.currentTarget.removeEventListener("pointerup", up)
    }
    event.currentTarget.addEventListener("pointermove", move)
    event.currentTarget.addEventListener("pointerup", up)
  }

  return (
    <div className="stack" style={{ gap: "0.55rem" }}>
      <div
        ref={viewport}
        className="stream-viewport"
        onPointerDown={onPointerDown}
        onDoubleClick={() => setView({ x: 0, y: 0, k: 1 })}
        role="img"
        aria-label={label}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="stream-viewport-svg"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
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
            return <path key={teamId} d={path.trim()} fill="none" stroke={COLORS[colorIndex % COLORS.length]} strokeWidth="2.2" />
          })}
          <text x={pad.l} y={height - 8} fontSize="11" fill="#6a6258">
            {shortDate(series[0].period)}
          </text>
          <text x={width - pad.r} y={height - 8} textAnchor="end" fontSize="11" fill="#6a6258">
            {shortDate(series[series.length - 1].period)}
          </text>
        </svg>
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
        {teamIds.map((teamId, colorIndex) => (
          <span key={teamId} className="text-sm" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
            <span aria-hidden style={{ width: 12, height: 3, background: COLORS[colorIndex % COLORS.length], display: "inline-block" }} />
            {names.get(teamId) ?? teamId}
          </span>
        ))}
      </div>
    </div>
  )
}

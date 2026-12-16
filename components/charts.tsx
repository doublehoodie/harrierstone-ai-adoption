import { shortDate } from "@/lib/dates"
import { axisTick } from "@/lib/format"
import type { WeekPoint } from "@/lib/analysis"
import { GETS_IT_FIRST_COLOR, WAITS_COLOR } from "@/lib/chart-colors"

export function CompareChart({
  series,
  unit,
  rollout,
}: {
  series: WeekPoint[]
  unit: string
  rollout: string
}) {
  if (series.length < 2) return null
  const width = 720
  const height = 250
  const pad = { l: 88, r: 12, t: 16, b: 32 }
  const values = series.flatMap((point) => [point.treatment, point.control].filter((value): value is number => value != null))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || Math.abs(max) || 1
  const yMin = min - span * 0.12
  const yMax = max + span * 0.12
  const y = (value: number) => pad.t + (1 - (value - yMin) / (yMax - yMin)) * (height - pad.t - pad.b)
  const x = (index: number) => pad.l + (index / (series.length - 1)) * (width - pad.l - pad.r)
  const rolloutIndex = series.findIndex((point) => point.phase === "post")
  const ticks = [yMax, (yMax + yMin) / 2, yMin]
  const treatment = linePath(series, "treatment", x, y)
  const control = linePath(series, "control", x, y)

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Weekly results for Gets it first and Waits" className="w-full">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} stroke="#e4e4e4" />
          <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#5f5f5f">
            {axisTick(tick, unit)}
          </text>
        </g>
      ))}
      {rolloutIndex > 0 && (
        <g>
          <line
            x1={x(rolloutIndex)}
            x2={x(rolloutIndex)}
            y1={pad.t}
            y2={height - pad.b}
            stroke={INK}
            strokeWidth="2"
            strokeDasharray={DOTS}
            strokeLinecap="round"
          />
          <text x={x(rolloutIndex) + 6} y={pad.t + 12} fontSize="11" fill={INK}>
            Rollout {shortDate(rollout)}
          </text>
        </g>
      )}
      {control && <path d={control} fill="none" stroke={WAITS_COLOR} strokeWidth="2.6" strokeDasharray={DOTS} strokeLinecap="round" />}
      {treatment && <path d={treatment} fill="none" stroke={GETS_IT_FIRST_COLOR} strokeWidth="2.4" strokeLinecap="round" />}
      <text x={pad.l} y={height - 6} fontSize="11" fill="#5f5f5f">
        {shortDate(series[0].period)}
      </text>
      <text x={width - pad.r} y={height - 6} textAnchor="end" fontSize="11" fill="#5f5f5f">
        {shortDate(series[series.length - 1].period)}
      </text>
    </svg>
  )
}

function linePath(
  series: WeekPoint[],
  key: "treatment" | "control",
  x: (index: number) => number,
  y: (value: number) => number,
): string | null {
  let path = ""
  let drawing = false
  series.forEach((point, index) => {
    const value = point[key]
    if (value == null) {
      drawing = false
      return
    }
    path += `${drawing ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)} `
    drawing = true
  })
  return path.trim() || null
}

/** Gets it first is a solid colored line, Waits a dotted one in the next color; go-live is a vertical line of ink dots. */
export const INK = "#0a0a0a"
export const COMPARISON = "#8a8a8a"
export const DOTS = "0 5"

export function LegendLine({ dotted, color }: { dotted: boolean; color?: string }) {
  return (
    <svg aria-hidden width="24" height="4">
      <line
        x1="2"
        x2="22"
        y1="2"
        y2="2"
        stroke={color ?? (dotted ? COMPARISON : INK)}
        strokeWidth="2.6"
        strokeDasharray={dotted ? DOTS : undefined}
        strokeLinecap="round"
      />
    </svg>
  )
}

export function ChartLegend({ comparison }: { comparison: boolean }) {
  return (
    <div className="row text-sm text-muted">
      <span className="inline-flex items-center gap-2">
        <LegendLine dotted={false} color={GETS_IT_FIRST_COLOR} /> Gets it first
      </span>
      {comparison && (
        <span className="inline-flex items-center gap-2">
          <LegendLine dotted color={WAITS_COLOR} /> Waits
        </span>
      )}
    </div>
  )
}

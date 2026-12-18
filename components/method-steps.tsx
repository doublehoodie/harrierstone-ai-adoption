import { LimitNote } from "@/components/limit-note"
import type { Report } from "@/lib/analysis"
import { MODEL_NAME } from "@/lib/chain"
import { shortDate } from "@/lib/dates"
import { formatChange, formatNumber, formatPct, formatRange, formatValue, plural } from "@/lib/format"
import { RANGE_LIMIT } from "@/lib/limits"
import type { StoredReading } from "@/lib/readings"
import type { Study } from "@/lib/types"

const READING: Record<StoredReading["reading"], string> = {
  cleared_bar: "Cleared the bar",
  below_bar: "Below the bar",
  cant_tell: "Can't tell yet",
  not_fairly_tested: "Not fairly tested",
}

/** Every step from the weekly numbers to the reading, in the order the workbook repeats them. */
export function MethodSteps({ study, report }: { study: Study; report: Report }) {
  const primary = report.primary
  const fit = primary?.fit
  if (!primary || !fit || fit.did == null || fit.se == null || fit.ciLow == null || fit.ciHigh == null || fit.preGap == null || fit.postGap == null) return null
  const level = (value: number) => {
    const shown = formatValue(value, primary.unit)
    return ["share", "score", "dollars"].includes(primary.unit) ? shown : `${shown} ${primary.unit}`
  }
  const gap = (value: number) => (report.comparison ? formatChange(value, primary.unit) : level(value))
  // The size of a change, so a share reads in points like the change above it.
  const size = (value: number) => formatChange(value, primary.unit).replace(/^\+/, "")
  const what = report.comparison ? "Average weekly gap" : "Average week"
  const steps: [string, string, string][] = [
    [`${what} before go-live`, gap(fit.preGap), report.comparison ? `Gets it first minus Waits, over ${plural(fit.nPre, "week")}.` : `Gets it first, over ${plural(fit.nPre, "week")}.`],
    [`${what} after go-live`, gap(fit.postGap), `Over ${plural(fit.nPost, "week")}.`],
    ["Change", formatChange(fit.did, primary.unit), "After minus before."],
    [
      "95% range",
      formatRange(fit.ciLow, fit.ciHigh, primary.unit),
      (fit.inflation ?? 1) > 1.005
        ? "From how much the weekly numbers move. Widened because a week resembles the one before it."
        : "From how much the weekly numbers move.",
    ],
  ]
  if (report.bar != null) {
    steps.push(["Bar", size(report.bar), `The smallest change worth paying for: ${formatPct(study.design.practicalEffectPct)} of where Gets it first started. The whole range has to be past it to clear the bar.`])
  }
  if (report.reshuffle) {
    steps.push(["Reshuffle check", report.reshuffle.enough ? `${formatNumber(report.reshuffle.atLeastAsLarge)} of ${formatNumber(report.reshuffle.splits)}` : "Too few teams", report.reshuffleNote ?? ""])
  }
  if (report.power?.mde != null) {
    steps.push(["Detectable change", size(report.power.mde), "The smallest change these groups would show four times in five."])
  }
  return (
    <section>
      <h3 className="section-title">How this was worked out</h3>
      <div className="card stack">
        <table className="data">
          <thead>
            <tr>
              <th>Step</th>
              <th>Result</th>
              <th>How</th>
            </tr>
          </thead>
          <tbody>
            {steps.map(([step, result, how]) => (
              <tr key={step}>
                <td>{step}</td>
                <td className="num">{result}</td>
                <td className="text-muted">{how}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <LimitNote limit={RANGE_LIMIT} />
        <p className="text-sm text-muted">
          Worked out with {MODEL_NAME}. The{" "}
          <a className="underline" href={`/studies/${study.id}/calculations`}>
            calculations workbook
          </a>{" "}
          shows the formula for each number.
        </p>
      </div>
    </section>
  )
}

const SHOWN = ["reading", "final", "change", "unit", "rangeLow", "rangeHigh", "weeksAfter"] as const

/** What the reading was, and from when. */
export function ReadingHistory({ history }: { history: StoredReading[] }) {
  // Method updates are stored too. One that changed nothing a reader sees is left out.
  const shown = history.filter((row, index) => {
    const older = history[index + 1]
    return !older || SHOWN.some((key) => row[key] !== older[key])
  })
  if (shown.length === 0) return null
  return (
    <section>
      <h3 className="section-title">Reading history</h3>
      <div className="card">
        <table className="data">
          <thead>
            <tr>
              <th>Since</th>
              <th>Reading</th>
              <th>Change</th>
              <th>95% range</th>
              <th>Weeks after go-live</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id}>
                <td>{shortDate(row.recordedAt)}</td>
                <td>{row.final || row.reading === "cant_tell" ? READING[row.reading] : `${READING[row.reading]} so far`}</td>
                <td className="num">{row.change == null || row.unit == null ? "Not measured yet." : formatChange(row.change, row.unit)}</td>
                <td className="num">{row.rangeLow == null || row.rangeHigh == null || row.unit == null ? "No range yet." : formatRange(row.rangeLow, row.rangeHigh, row.unit)}</td>
                <td className="num">{row.weeksAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

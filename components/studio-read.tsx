"use client"

import { ChartLegend, CompareChart } from "@/components/charts"
import { ChainView } from "@/components/chain-view"
import { DecisionView } from "@/components/decision-view"
import { WarRoom } from "@/components/war-room"
import type { Report } from "@/lib/analysis"
import { modelHeading } from "@/lib/chain"
import { liveLabel, rolloutFinished, rolloutWindow, weekCounts } from "@/lib/progress"
import type { Study } from "@/lib/types"

/** Read mode: the study report. Live while the window is open; final when it has ended. */
export function StudioRead({ study, report }: { study: Study; report: Report }) {
  const finished = rolloutFinished(study)
  const ongoing = Boolean(liveLabel(study)) || (study.design.locked && !finished)
  const weeks = weekCounts(study)
  const window = rolloutWindow(study)

  if (finished) {
    return (
      <div className="studio-read">
        <DecisionView study={study} report={report} reportPage />
        <ModelHow study={study} />
      </div>
    )
  }

  if (ongoing) {
    return (
      <div className="studio-read">
        <div className="studio-read-head no-print">
          <div>
            <p className="kicker">Live report</p>
            <h1 className="screen-title">Reading as the weeks come in</h1>
            <p className="screen-note">
              {window ?? "The measurement window is open."} This updates as data lands; the keep / expand / cut finding waits until the planned weeks are on file.
            </p>
          </div>
          <div className="row">
            <a className="btn btn-ghost" href={`/studies/${study.id}/calculations`}>
              Download calculations
            </a>
            <a className="btn btn-ghost" href={`/studies/${study.id}/pdf`} download>
              Save as PDF
            </a>
          </div>
        </div>
        <WarRoom study={study} report={report} />
        <ChainView study={study} report={report} />
        {report.primary && report.primary.series.length > 1 && (
          <section className="card stack">
            <div className="row justify-between">
              <h2 className="font-semibold">{report.primary.name}</h2>
              {report.primary.series.some((point) => point.control != null) && <ChartLegend comparison />}
            </div>
            <CompareChart series={report.primary.series} unit={report.primary.unit} rollout={study.design.rolloutDate} />
            <p className="text-sm text-muted">
              {weeks.post} measurement week{weeks.post === 1 ? "" : "s"} on file
              {study.design.plannedPostWeeks ? ` of ${study.design.plannedPostWeeks} planned` : ""}.
            </p>
          </section>
        )}
        <ModelHow study={study} />
      </div>
    )
  }

  return (
    <div className="studio-read">
      <div className="studio-read-head">
        <div>
          <p className="kicker">Report preview</p>
          <h1 className="screen-title">What the report will show</h1>
          <p className="screen-note">
            Lock and go live to open the live report. Until then, this is the chain as designed and the reading that would appear once weeks are on file.
          </p>
        </div>
      </div>
      <ChainView study={study} report={report} />
      <ModelHow study={study} />
      {report.lede && (
        <section className="card stack">
          <h2 className="font-semibold">{report.title}</h2>
          <p className="text-sm">{report.lede}</p>
        </section>
      )}
    </div>
  )
}

function ModelHow({ study }: { study: Study }) {
  const threshold = Math.round((study.useThreshold?.share ?? 0.5) * 100)
  return (
    <section className="card stack" aria-label={modelHeading()}>
      <h2 className="font-semibold">{modelHeading()}</h2>
      <p className="text-sm text-muted">How this study is measured.</p>
      <p className="text-sm">
        The chain links Use → Outcomes → Value, then ends at a Verdict. Use is who used the tool and whether they cleared the pre-registered bar ({threshold}%
        {study.useThreshold?.confirmed ? ", confirmed" : ", not yet confirmed"}). Outcomes are the work metrics locked before go-live, read against a comparison group when one exists. Value is what that change is worth — already in dollars, converted with a named rate, or left as cost per outcome. Conditions and Experience explain the result; they never decide it.
      </p>
      <p className="text-sm text-muted">
        Keep / expand / cut names where the chain held or broke: a use gap, an outcome gap, a value gap, or that the chain holds. Withheld findings stay in plain language. The PDF and the calculations workbook repeat the same estimate: on the Estimate sheet, column B is a formula and column C is the published number.
      </p>
    </section>
  )
}

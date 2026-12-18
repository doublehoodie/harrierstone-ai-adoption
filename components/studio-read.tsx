"use client"

import { ChartLegend, CompareChart } from "@/components/charts"
import { ChainView } from "@/components/chain-view"
import { AfterGoLive, DecisionView } from "@/components/decision-view"
import { DecisionRecord } from "@/components/decision-record"
import { InfoButton } from "@/components/info-button"
import { MethodSteps, ReadingHistory } from "@/components/method-steps"
import { WarRoom } from "@/components/war-room"
import type { Report } from "@/lib/analysis"
import { peerBenchmark, type BenchmarkResult } from "@/lib/always-on"
import { formatChange, formatRange } from "@/lib/format"
import { liveLabel, rolloutFinished, rolloutWindow, weekCounts } from "@/lib/progress"
import type { StoredReading } from "@/lib/readings"
import type { Study } from "@/lib/types"
import type { BenchmarkPeer } from "@/lib/workspace"

/** Read mode: the study report. Live while the window is open; final when it has ended. */
export function StudioRead({
  study,
  report,
  history = [],
  peers = [],
  privacyFloor = 5,
}: {
  study: Study
  report: Report
  history?: StoredReading[]
  peers?: BenchmarkPeer[]
  privacyFloor?: number
}) {
  const finished = rolloutFinished(study)
  const ongoing = Boolean(liveLabel(study)) || (study.design.locked && !finished)
  const weeks = weekCounts(study)
  const window = rolloutWindow(study)
  const benchmark = peerBenchmark(study, peers, privacyFloor)

  if (finished) {
    return (
      <div className="studio-read">
        <DecisionView study={study} report={report} reportPage />
        <ReadingHistory history={history} />
        <BenchmarkCard study={study} report={report} benchmark={benchmark} />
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
            {window && <p className="screen-note">{window}</p>}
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
        {report.endedEarly && <p className="text-sm">{report.endedEarly}</p>}
        <AfterGoLive report={report} />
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
              {weeks.post} measurement week{weeks.post === 1 ? "" : "s"}
              {study.design.plannedPostWeeks ? ` of ${study.design.plannedPostWeeks} planned` : ""}.
            </p>
          </section>
        )}
        <MethodSteps study={study} report={report} />
        {report.ownerDecision && (
          <section className="card stack">
            <h2 className="font-semibold">Decision</h2>
            <DecisionRecord study={study} report={report} />
          </section>
        )}
        <ReadingHistory history={history} />
        <BenchmarkCard study={study} report={report} benchmark={benchmark} />
      </div>
    )
  }

  return (
    <div className="studio-read">
      <div className="studio-read-head">
        <div>
          <p className="kicker">Report preview</p>
          <h1 className="screen-title">What the report will show</h1>
        </div>
      </div>
      <ChainView study={study} report={report} />
      {report.lede && (
        <section className="card stack">
          <h2 className="font-semibold">{report.title}</h2>
          <p className="text-sm">{report.lede}</p>
        </section>
      )}
    </div>
  )
}

function BenchmarkCard({
  study,
  report,
  benchmark,
}: {
  study: Study
  report: Report
  benchmark: BenchmarkResult
}) {
  const primary = report.primary
  return (
    <section className="card stack" aria-label="Benchmarks">
      <div className="row justify-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <h2 className="font-semibold">Peer range</h2>
        <span className="row">
          {benchmark.status === "ok" && <span className="pill">{benchmark.label}</span>}
          <InfoButton
            label="Peer range"
            lines={["Peers share the metric definition and the main O*NET role.", "Shown as ranges only."]}
          />
        </span>
      </div>
      <p className="text-sm">
        Your result
        {primary?.did == null
          ? ": not recorded yet."
          : ` for ${primary.name}: ${formatChange(primary.did, primary.unit)}${
              primary.ciLow != null && primary.ciHigh != null
                ? ` (95% range ${formatRange(primary.ciLow, primary.ciHigh, primary.unit)})`
                : ""
            }.`}
      </p>
      {benchmark.status === "ok" ? (
        <p className="text-sm">
          Peers: {formatChange(benchmark.low, benchmark.unit)} to {formatChange(benchmark.high, benchmark.unit)} (mid {formatChange(benchmark.mid, benchmark.unit)}) across{" "}
          {benchmark.companies} anonymized companies.
        </p>
      ) : (
        <p className="text-sm text-muted">{benchmark.reason}</p>
      )}
      {study.baselineFromStream && (
        <p className="text-sm text-muted">
          {study.baselineFromStream.weeksAttached
            ? `${study.baselineFromStream.weeksAttached} baseline weeks attached from the ${study.baselineFromStream.streamName} stream`
            : `Baseline from the ${study.baselineFromStream.streamName} stream`}
          {study.baselineFromStream.definitionVersionId ? ` under definition ${study.baselineFromStream.definitionVersionId}` : ""}.
        </p>
      )}
    </section>
  )
}

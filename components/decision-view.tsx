import type { Effect, Report } from "@/lib/analysis"
import { ChainView } from "@/components/chain-view"
import { ChartLegend, CompareChart } from "@/components/charts"
import { MethodSteps } from "@/components/method-steps"
import { InfoButton } from "@/components/info-button"
import { shortDate } from "@/lib/dates"
import { SEGMENT_RULE_LINES } from "@/lib/method"
import { formatChange, formatDelta, formatMoney, formatPct, formatRange, formatValue, plural, readingClass } from "@/lib/format"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { Study } from "@/lib/types"

export function DecisionBanner({ report, study }: { report: Report; study: Study }) {
  const decided = Boolean(report.ownerDecision)
  return (
    <section className="banner stack" style={{ gap: "1rem" }}>
      <div>
        <p className="kicker">{FUNCTION_LABEL[study.functionId]}</p>
        <div className="row" style={{ gap: "2rem", alignItems: "flex-start", flexWrap: "wrap" }}>
          <div className="stack" style={{ gap: "0.35rem", minWidth: "12rem" }}>
            <p className="text-sm text-muted">Reading</p>
            <h2 className={readingClass(report.primary, report.settled)}>{report.readingLabel}</h2>
          </div>
          <div className="stack" style={{ gap: "0.35rem", minWidth: "12rem" }}>
            <p className="text-sm text-muted">Decision</p>
            <h2 className={decided ? undefined : "text-muted"}>{report.ownerDecision ? report.decisionLabel : "No decision yet"}</h2>
            {report.ownerDecision && (
              <p className="text-sm text-muted">
                {report.ownerDecision.by} on {shortDate(report.ownerDecision.at)}
              </p>
            )}
            {report.ownerDecision?.reason && <p className="text-sm">{report.ownerDecision.reason}</p>}
          </div>
        </div>
        <p className="max-w-3xl text-[1.05rem] leading-relaxed mt-3">{report.lede}</p>
        {report.goalLine && <p className="mt-2 text-sm">{report.goalLine}</p>}
        {report.endedEarly && <p className="mt-3 text-sm">{report.endedEarly}</p>}
        {report.reasons.length > 0 && (
          <ul className="mt-4 max-w-3xl list-disc space-y-1 pl-5 text-sm">
            {report.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </div>
      <ChainView study={study} report={report} />
    </section>
  )
}

export function DecisionView({ study, report, reportPage = false }: { study: Study; report: Report; reportPage?: boolean }) {
  const primary = report.primary
  return (
    <div className="stack" style={{ gap: "1.6rem" }}>
      <div className="row no-print justify-between">
        <h1 className="screen-title">{reportPage ? "Report" : "Outcome"}</h1>
        <div className="row">
          <a className="btn btn-ghost" href={`/studies/${study.id}/calculations`}>
            Download calculations
          </a>
          <a className="btn btn-ghost" href={`/studies/${study.id}/pdf`} download>
            Save as PDF
          </a>
        </div>
      </div>
      <DecisionBanner report={report} study={study} />
      <AfterGoLive report={report} />
      {report.exploratory && (
        <div className="callout callout-warn">
          <p className="callout-title">Exploratory</p>
        </div>
      )}
      {report.warnings.length > 0 && (
        <div className="callout callout-warn">
          <p className="callout-title">Read this too</p>
          <ul className="list-disc space-y-1 pl-5">
            {report.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="card stack">
        <div className="row justify-between">
          <h3 className="section-title">{primary?.name ?? "Primary outcome"}</h3>
          <span className="row">
            {primary && <Confidence confidence={primary.confidence} />}
            {primary && <InfoButton label="How the change is estimated" lines={[primary.note]} />}
          </span>
        </div>
        {primary && primary.series.length > 1 ? (
          <>
            <ChartLegend comparison={report.comparison && primary.series.some((point) => point.control != null)} />
            <CompareChart series={primary.series} unit={primary.unit} rollout={study.design.rolloutDate} />
            <EffectTable effects={[primary]} mark={report.settled} />
          </>
        ) : (
          <p className="text-muted">Needs weeks before and after go-live</p>
        )}
      </section>

      <MethodSteps study={study} report={report} />

      {report.effects.length > 1 && (
        <section>
          <h3 className="section-title">The other metrics</h3>
          <div className="card">
            <EffectTable effects={report.effects.filter((effect) => !effect.primary)} mark={report.settled} />
          </div>
        </section>
      )}

      <section id="spend">
        <div className="row justify-between mb-3">
          <h3 className="section-title">What it cost</h3>
          <InfoButton label="How cost is read" lines={report.costNotes} />
        </div>
        <div className="card stack">
          <div className="grid-2">
            <Fact label="Seat spend" value={formatMoney(report.spend.seats)} />
            <Fact label="Token and API spend" value={formatMoney(report.spend.tokens)} />
            <Fact label="Agent spend" value={formatMoney(report.spend.agents)} />
            <Fact label="Other spend" value={formatMoney(report.spend.other)} />
          </div>
          <p className="num text-lg">
            {formatMoney(report.spend.total)} <span className="text-sm text-muted">in this window</span>
          </p>
          {report.spend.activeRate != null && (
            <p className="text-sm">
              In a typical measurement week, {formatPct(report.spend.activeRate)} of the {plural(report.spend.treatmentHeadcount, "Seat")} who get it first were used.
            </p>
          )}
          {report.costs.length > 0 && (
            <table className="data">
              <thead>
                <tr>
                  <th>Way of working</th>
                  <th>Cost</th>
                  <th>What is in the number</th>
                </tr>
              </thead>
              <tbody>
                {report.costs.map((row) => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td className="num">{row.cost == null ? "No rate yet. Add it on Value." : `${formatMoney(row.cost)} per ${row.unit}`}</td>
                    <td className="text-muted">{row.includes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section id="people">
        <div className="row justify-between mb-3">
          <h3 className="section-title">Adoption</h3>
          <InfoButton
            label="How adoption is read"
            lines={[
              "Who used it, at the team. It explains the rollout. The primary metric is the result.",
              "Teams that use a tool more may already have been different.",
              ...SEGMENT_RULE_LINES,
              "Segments need usage for at least three teams.",
            ]}
          />
        </div>
        <div className="card stack">
          {report.autoMapRate != null && (
            <p className="text-sm text-muted">
              {formatPct(report.autoMapRate)} of job titles were recognized without an edit.
              {report.autoMapRate < 0.7 ? " The picture of the work is thin." : ""}
            </p>
          )}
          {report.segments.length === 0 ? (
            <p className="text-muted">No adoption segments yet</p>
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Segment</th>
                  <th>People</th>
                  <th>Sessions / person</th>
                  <th>Breadth</th>
                  <th>Outcome change</th>
                </tr>
              </thead>
              <tbody>
                {report.segments.map((segment) => (
                  <tr key={segment.id}>
                    <td>{segment.label}</td>
                    <td className="num">{segment.suppressed ? "Hidden. Fewer than 5 people." : segment.n}</td>
                    <td className="num">{segment.suppressed ? "Hidden. Fewer than 5 people." : formatValue(segment.sessionsPerUser, "score")}</td>
                    <td className="num">{segment.suppressed ? "Hidden. Fewer than 5 people." : formatPct(segment.breadth)}</td>
                    <td className="num">
                      {segment.suppressed
                        ? "Hidden. Fewer than 5 people."
                        : segment.primaryDelta == null || !primary
                          ? "No outcome change yet."
                          : formatDelta(segment.primaryDelta, primary.unit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <PulseTable report={report} />
          {report.pulseResponseRate != null && (
            <p className="text-sm text-muted">
              Baseline check-in replies {formatPct(report.pulseResponseRate)} of {plural(study.pulses.find((wave) => wave.kind === "baseline")?.invited ?? 0, "person")} invited.
            </p>
          )}
        </div>
      </section>

      <section id="operations">
        <h3 className="section-title">Reading</h3>
        <div className="card stack">
          <p>{report.nextStep}</p>
          <div className="lens-nav no-print">
            <a className="pill" href="#people">People</a>
            <a className="pill" href="#spend">Spend</a>
            <a className="pill" href="#operations">Operations</a>
          </div>
        </div>
      </section>

      {report.suppressed.length > 0 && (
        <section>
          <h3 className="section-title">Hidden groups</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {report.suppressed.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      {reportPage && (
        <section>
          <h3 className="section-title">Who was in it</h3>
          <div className="card">
            <table className="data">
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Group</th>
                  <th>People</th>
                </tr>
              </thead>
              <tbody>
                {study.teams.map((team) => (
                  <tr key={team.id}>
                    <td>{team.name}</td>
                    <td>{team.arm === "treatment" ? "Gets it first" : team.arm === "control" ? "Waits" : "Left out"}</td>
                    <td className="num">{team.headcount < study.privacyFloor ? "Hidden" : team.headcount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

    </div>
  )
}

export function AfterGoLive({ report }: { report: Report }) {
  const changes = report.postLiveChanges ?? []
  if (changes.length === 0) return null
  return (
    <section className="stack">
      <h3 className="section-title">Changes after go-live</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {changes.map((change) => (
          <li key={`${change.at}-${change.text}`}>
            {change.text.startsWith("Rate added") ? change.text : `${shortDate(change.at)}. ${change.text}`}
          </li>
        ))}
      </ul>
    </section>
  )
}

function EffectTable({ effects, mark }: { effects: Effect[]; mark: boolean }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Metric</th>
          <th>Change</th>
          <th>95% range</th>
          <th>Read</th>
        </tr>
      </thead>
      <tbody>
        {effects.map((effect) => (
          <tr key={effect.metricId}>
            <td>
              {effect.name}
              {effect.primary && <span className="pill pill-strong ml-2">Primary</span>}
            </td>
            <td className={`num ${readingClass(effect, mark)}`}>{effect.did == null ? "Not measured yet." : formatChange(effect.did, effect.unit)}</td>
            <td className="num">{effect.ciLow == null || effect.ciHigh == null ? "No range yet." : formatRange(effect.ciLow, effect.ciHigh, effect.unit)}</td>
            <td>{readEffect(effect, mark)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function readEffect(effect: Effect, settled: boolean): string {
  if (effect.did == null) return "Not enough weeks"
  if (!effect.detectable) return "Range includes no change"
  if (!settled) return "Range leaves out no change"
  return effect.favorable ? "Agreed direction" : "Other direction"
}

function Confidence({ confidence }: { confidence: Effect["confidence"] }) {
  const label = { high: "Narrow range", moderate: "Usable range", low: "Uncertain", insufficient: "Not enough" }[confidence]
  const tone = confidence === "high" ? "pill-good" : confidence === "moderate" ? "pill-strong" : confidence === "low" ? "pill-warn" : "pill"
  return <span className={`pill ${tone}`}>{label}</span>
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="kicker">{label}</p>
      <p className="num mt-1 text-lg">{value}</p>
    </div>
  )
}

function PulseTable({ report }: { report: Report }) {
  if (report.pulses.length === 0) return <p className="text-sm text-muted">No check-in scores yet</p>
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Question</th>
          <th>Group</th>
          <th>Baseline</th>
          <th>Follow-up</th>
          <th>n</th>
        </tr>
      </thead>
      <tbody>
        {report.pulses.map((row) => (
          <tr key={`${row.arm}-${row.construct}`}>
            <td>{row.construct}</td>
            <td>{row.arm === "treatment" ? "Rollout" : "Comparison"}</td>
            <td className="num">{row.baseline == null ? "No baseline score yet." : row.baseline.toFixed(2)}</td>
            <td className="num">{row.followup == null ? "No follow-up score yet." : row.followup.toFixed(2)}</td>
            <td className="num">{row.n}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

"use client"

import Link from "next/link"
import { useEffect, useState, useActionState } from "react"
import {
  acceptRole,
  launchPulse,
  markNotice,
  saveInspector,
  saveLink,
  setJoinsValueTotal,
  setRoleMapping,
  setValueConversion,
  uploadAgents,
  uploadOrg,
  uploadOutcomes,
  uploadSpend,
  uploadUsage,
} from "@/app/actions"
import { InfoButton } from "@/components/info-button"
import { Status, UploadButton, useRunner } from "@/components/use-runner"
import { CONDITION_ITEMS, layerLabel } from "@/lib/chain"
import { isPre, shortDate } from "@/lib/dates"
import { formatMoney, formatPct, formatValue } from "@/lib/format"
import { selectableSources, sourceChoices, sourceFaceLabel, sourceValue } from "@/lib/node-source"
import type { Occupation } from "@/lib/ontology"
import { weekCounts } from "@/lib/progress"
import { getTemplate } from "@/lib/templates"
import type { Report } from "@/lib/analysis"
import type { CanvasMode } from "@/lib/status"
import type { ChainNode, Study } from "@/lib/types"
import type { Connection } from "@/lib/workspace"

export function NodeInspector({
  study,
  node,
  report,
  mode,
  occupations,
  connections,
}: {
  study: Study
  node: ChainNode
  report: Report
  mode: CanvasMode
  occupations: Occupation[]
  connections: Record<string, Connection>
}) {
  const { run, pending, error, warnings } = useRunner()
  const [saved, setSaved] = useState<string | null>(null)
  const runMode = mode === "run"

  function save(field: string, value: string) {
    run(async () => {
      const result = await saveInspector(study.id, node.id, field, value)
      if (result.ok) setSaved(field)
      return result
    })
  }

  return (
    <div className="inspector stack">
      <header className="stack" style={{ gap: "0.2rem" }}>
        <p className="kicker">{layerLabel(node.kind)}</p>
        <InlineName title={node.title} pending={pending} onSave={(value) => save("title", value)} />
        <p className="text-sm text-muted">{headerStatus(study, node, report)}</p>
      </header>

      {!runMode && <Setup study={study} node={node} report={report} occupations={occupations} pending={pending} saved={saved} save={save} />}

      {!runMode && node.kind !== "value" && (
        <SourceBlock study={study} node={node} connections={connections} pending={pending} saved={saved === "source"} save={save} run={run} />
      )}

      {runMode && <RunStatus study={study} node={node} report={report} />}

      <Status error={error} warnings={warnings} />
    </div>
  )
}

export function LinkInspector({ study, edgeId }: { study: Study; edgeId: string }) {
  const edge = study.graph.edges.find((item) => item.id === edgeId)
  const { run, pending, error } = useRunner()
  const [saved, setSaved] = useState(false)
  if (!edge) return <p className="text-sm text-muted">Link removed</p>
  const from = study.graph.nodes.find((node) => node.id === edge.from)
  const to = study.graph.nodes.find((node) => node.id === edge.to)
  return (
    <div className="inspector stack">
      <header className="stack" style={{ gap: "0.2rem" }}>
        <p className="kicker">Link</p>
        <p className="font-semibold">
          {from?.title ?? edge.from} → {to?.title ?? edge.to}
        </p>
      </header>
      <section className="stack">
        <p className="kicker">Setup</p>
        {study.design.locked ? (
          <p>{edge.rationale || "No reason written"}</p>
        ) : (
          <label className="field">
            <span>Why this link</span>
            <textarea
              className="input"
              defaultValue={edge.rationale ?? ""}
              disabled={pending}
              placeholder="Why we expect this to move the next step"
              onBlur={(event) => {
                const next = event.target.value
                if (next.trim() === (edge.rationale ?? "")) return
                run(async () => {
                  const result = await saveLink(study.id, edge.id, next)
                  if (result.ok) setSaved(true)
                  return result
                })
              }}
            />
            {saved && <span className="form-note">Saved</span>}
          </label>
        )}
      </section>
      <Status error={error} warnings={[]} />
    </div>
  )
}

function Setup({
  study,
  node,
  report,
  occupations,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  report: Report
  occupations: Occupation[]
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  return (
    <section className="stack">
      <p className="kicker">Setup</p>
      {node.kind === "investment" && <InvestmentSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "people" && <PeopleSetup study={study} node={node} occupations={occupations} pending={pending} saved={saved} save={save} />}
      {node.kind === "use" && <UseSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "outcome" && <OutcomeSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "value" && <ValueSetup study={study} node={node} />}
      {node.kind === "condition" && <ConditionSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "experience" && <ExperienceSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "verdict" && <VerdictReading study={study} report={report} />}
    </section>
  )
}

function InvestmentSetup({
  study,
  node,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const locked = study.design.locked
  if (locked) {
    return (
      <Facts
        rows={[
          ["Tool", node.tool || study.tool],
          ["Vendor", node.vendor || "Not set"],
          ["Investment type", study.investmentKind],
          ["Annual cost", node.annualCost != null ? formatMoney(node.annualCost) : "Not set"],
          ["Seats", node.seats != null ? String(node.seats) : "Not set"],
          ["Owner", study.owner],
          ["Go-live date", shortDate(study.design.rolloutDate)],
        ]}
      />
    )
  }
  return (
    <>
      <BlurField label="Tool" value={node.tool || study.tool} saved={saved === "tool"} disabled={pending} onSave={(value) => save("tool", value)} />
      <BlurField label="Vendor" value={node.vendor ?? ""} saved={saved === "vendor"} disabled={pending} onSave={(value) => save("vendor", value)} />
      <label className="field">
        <span>Investment type</span>
        <select className="input" value={study.investmentKind} disabled={pending} onChange={(event) => save("investmentKind", event.target.value)}>
          <option value="seats">Seats</option>
          <option value="agent">Agent</option>
          <option value="training">Training</option>
          <option value="mixed">Mixed</option>
        </select>
        {saved === "investmentKind" && <Saved />}
      </label>
      <BlurField label="Annual cost" value={node.annualCost != null ? String(node.annualCost) : ""} type="number" saved={saved === "annualCost"} disabled={pending} onSave={(value) => save("annualCost", value)} />
      <BlurField label="Seats" value={node.seats != null ? String(node.seats) : ""} type="number" saved={saved === "seats"} disabled={pending} onSave={(value) => save("seats", value)} />
      <BlurField label="Owner" value={study.owner} saved={saved === "owner"} disabled={pending} onSave={(value) => save("owner", value)} />
      <label className="field">
        <span>Go-live date</span>
        <input className="input" type="date" defaultValue={study.design.rolloutDate} disabled={pending} onBlur={(event) => {
          if (event.target.value !== study.design.rolloutDate) save("rolloutDate", event.target.value)
        }} />
        {saved === "rolloutDate" && <Saved />}
      </label>
    </>
  )
}

function PeopleSetup({
  study,
  node,
  occupations,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  occupations: Occupation[]
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const { run } = useRunner()
  const team = study.teams.find((item) => item.id === node.teamId)
  const role = study.roles.find((item) => item.id === team?.roleId)
  const locked = study.design.locked
  const arm = node.arm === "control" ? "control" : "treatment"
  return (
    <>
      {locked ? (
        <Facts
          rows={[
            ["Headcount", String(node.headcount ?? team?.headcount ?? 0)],
            ["Rollout", arm === "treatment" ? "Gets it first" : "Waits"],
          ]}
        />
      ) : (
        <>
          <BlurField label="Headcount" value={String(node.headcount ?? team?.headcount ?? "")} type="number" saved={saved === "headcount"} disabled={pending} onSave={(value) => save("headcount", value)} />
          <div className="stack" style={{ gap: "0.35rem" }}>
            <span className="kicker">Rollout</span>
            <div className="row">
              <button type="button" className={arm === "treatment" ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("arm", "treatment")}>
                Gets it first
              </button>
              <button type="button" className={arm === "control" ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("arm", "control")}>
                Waits
              </button>
            </div>
            {saved === "arm" && <Saved />}
          </div>
        </>
      )}
      <div className="stack">
        <p className="kicker">Titles</p>
        {!role && <p className="text-sm text-muted">No titles on this group.</p>}
        {role && (
          <article className="stack">
            <p className="font-semibold">{role.title}</p>
            <p className="text-sm">
              {role.onetTitle ?? "No match yet"}
              {role.confidence > 0 ? ` · ${formatPct(role.confidence)} match` : ""}
            </p>
            {!locked && (
              <div className="row">
                <label className="field" style={{ flex: 1 }}>
                  <span className="sr-only">Change occupation</span>
                  <select
                    className="input"
                    value={role.onetCode ?? ""}
                    onChange={(event) => {
                      const code = event.target.value
                      if (code) run(() => setRoleMapping(study.id, role.id, code))
                    }}
                  >
                    <option value="">Change…</option>
                    {occupations.map((occupation) => (
                      <option key={occupation.code} value={occupation.code}>
                        {occupation.title}
                      </option>
                    ))}
                  </select>
                </label>
                {!role.reviewed && (
                  <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => acceptRole(study.id, role.id))}>
                    Accept
                  </button>
                )}
              </div>
            )}
          </article>
        )}
      </div>
    </>
  )
}

function UseSetup({
  study,
  node,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const threshold = node.threshold ?? study.useThreshold
  const share = Math.round(threshold.share * 100)
  const locked = study.design.locked
  const counts = threshold.basis === "work_items" ? "Share of eligible work items" : "People using it in a typical week"
  if (locked) {
    return (
      <Facts
        rows={[
          ["Use bar", `${share}%`],
          ["What counts as use", counts],
          ["Cadence", node.cadence ?? "weekly"],
          ["Reason", node.thresholdReason || "None"],
        ]}
      />
    )
  }
  return (
    <>
      <BlurField label="Use bar, %" value={String(share)} type="number" saved={saved === "useShare"} disabled={pending} onSave={(value) => save("useShare", value)} />
      <p className="form-note">Default is 50%. More than 20 points from 50% needs a one-line reason.</p>
      <label className="field">
        <span>Reason</span>
        <input className="input" defaultValue={node.thresholdReason ?? ""} disabled={pending} placeholder="Why this bar fits this rollout" onBlur={(event) => {
          if (event.target.value.trim() !== (node.thresholdReason ?? "")) save("useReason", event.target.value)
        }} />
        {saved === "useReason" && <Saved />}
      </label>
      <label className="field">
        <span>What counts as use</span>
        <select className="input" value={threshold.basis} disabled={pending} onChange={(event) => save("useBasis", event.target.value)}>
          <option value="seats">People using it in a typical week</option>
          <option value="work_items">Share of eligible work items</option>
        </select>
        {saved === "useBasis" && <Saved />}
      </label>
      <label className="field">
        <span>Cadence</span>
        <select className="input" value={node.cadence ?? "weekly"} disabled={pending} onChange={(event) => save("cadence", event.target.value)}>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        {saved === "cadence" && <Saved />}
      </label>
    </>
  )
}

function OutcomeSetup({
  study,
  node,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const metric = study.metrics.find((item) => item.id === node.metricId)
  const locked = study.design.locked && !metric?.addedAfterGoLive
  const groups = study.graph.nodes.filter((item) => item.kind === "people" && item.teamId)
  const compared = groups.filter((group) => groupIsCompared(study, node, group))
  const baselineWeeks = metric
    ? new Set(study.outcomes.filter((point) => point.metricId === metric.id && isPre(point.period, study.design.rolloutDate)).map((point) => point.period)).size
    : 0
  const stream = study.baselineFromStream && study.baselineFromStream.metricId === node.metricId ? study.baselineFromStream.streamName : "No matching stream"
  if (!metric) return <p className="text-sm text-muted">This outcome has no metric.</p>
  return (
    <>
      {metric.addedAfterGoLive && <p className="text-sm text-muted">Added after go-live. Not used for the verdict.</p>}
      {locked ? (
        <Facts
          rows={[
            ["Unit", metric.unit],
            ["Direction", metric.direction === "lower_better" ? "Lower is better" : "Higher is better"],
            ["How it is measured", metric.description || metric.sourceHint],
            ["Primary", node.primary || metric.id === study.primaryMetricId ? "Yes" : "No"],
            ["Compared on", compared.map((group) => group.title).join(", ") || "None"],
            ["Baseline weeks on file", String(baselineWeeks)],
            ["Baseline stream", stream],
          ]}
        />
      ) : (
        <>
          <BlurField label="Unit" value={metric.unit} saved={saved === "unit"} disabled={pending} onSave={(value) => save("unit", value)} />
          <label className="field">
            <span>Which direction is better</span>
            <select className="input" value={metric.direction} disabled={pending} onChange={(event) => save("direction", event.target.value)}>
              <option value="higher_better">Higher is better</option>
              <option value="lower_better">Lower is better</option>
            </select>
            {saved === "direction" && <Saved />}
          </label>
          <label className="field">
            <span>How it is measured</span>
            <textarea className="input" defaultValue={metric.description} disabled={pending} onBlur={(event) => {
              if (event.target.value.trim() !== metric.description) save("measured", event.target.value)
            }} />
            {saved === "measured" && <Saved />}
          </label>
          <div className="stack" style={{ gap: "0.35rem" }}>
            <span className="kicker">Primary</span>
            <div className="row">
              <button type="button" className={metric.id === study.primaryMetricId ? "btn" : "btn btn-ghost"} disabled={pending || Boolean(metric.addedAfterGoLive)} onClick={() => save("primary", "yes")}>
                Yes
              </button>
              <button type="button" className={metric.id !== study.primaryMetricId ? "btn" : "btn btn-ghost"} disabled>
                No
              </button>
            </div>
            {saved === "primary" && <Saved />}
          </div>
          <div className="stack">
            <span className="kicker">Compared on</span>
            {groups.map((group) => {
              const on = groupIsCompared(study, node, group)
              return (
                <label key={group.id} className="row text-sm">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={pending}
                    onChange={(event) => save("compared", `${group.teamId}:${event.target.checked ? "on" : "off"}`)}
                  />
                  {group.title}
                </label>
              )
            })}
          </div>
          <Facts
            rows={[
              ["Baseline weeks on file", String(baselineWeeks)],
              ["Baseline stream", stream],
            ]}
          />
        </>
      )}
    </>
  )
}

function ConditionSetup({
  node,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const item = CONDITION_ITEMS.find((entry) => entry.id === node.conditionId)
  const answer = node.met === true ? "yes" : node.met === false ? "no" : "unset"
  return (
    <>
      <p className="font-semibold">{item?.question ?? node.title}</p>
      <div className="row">
        {(
          [
            ["yes", "Yes"],
            ["no", "No"],
            ["unset", "Not checked yet"],
          ] as const
        ).map(([value, label]) => (
          <button key={value} type="button" className={answer === value ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("met", value)}>
            {label}
          </button>
        ))}
      </div>
      {saved === "met" && <Saved />}
      <label className="field">
        <span>As of</span>
        <input className="input" type="date" defaultValue={node.asOf ?? ""} disabled={pending} onBlur={(event) => {
          if (event.target.value !== (node.asOf ?? "")) save("asOf", event.target.value)
        }} />
        {saved === "asOf" && <Saved />}
      </label>
      <label className="field">
        <span>Note</span>
        <textarea className="input" defaultValue={node.note ?? ""} disabled={pending} onBlur={(event) => {
          if (event.target.value.trim() !== (node.note ?? "")) save("note", event.target.value)
        }} />
        {saved === "note" && <Saved />}
      </label>
    </>
  )
}

function ExperienceSetup({
  study,
  node,
  pending,
  saved,
  save,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const { run } = useRunner()
  const items = getTemplate(study.functionId).pulse
  const channel = node.channel ?? study.pulses[0]?.channel ?? "email"
  return (
    <>
      <ul className="stack" style={{ gap: "0.35rem" }}>
        {items.map((item) => (
          <li key={item.id} className="text-sm">
            {item.text.replace("[tool]", study.tool || "the tool")}
          </li>
        ))}
      </ul>
      <div className="stack" style={{ gap: "0.35rem" }}>
        <span className="kicker">Channel</span>
        <div className="row">
          <button type="button" className={channel === "email" ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("channel", "email")}>
            Email
          </button>
          <button type="button" className={channel === "slack" ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("channel", "slack")}>
            Slack
          </button>
        </div>
        {saved === "channel" && <Saved />}
      </div>
      <div className="stack">
        <p className="kicker">Schedule</p>
        <p className="text-sm">Baseline before go-live</p>
        <p className="text-sm">Follow-up at the end</p>
      </div>
      <div className="row">
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => launchPulse(study.id, channel))}>
          Record a check-in
        </button>
        <Link className="text-link" href={`/notice/${study.id}`}>
          Employee notice
        </Link>
        {!study.noticePlanned && (
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => markNotice(study.id))}>
            Notice is planned
          </button>
        )}
      </div>
    </>
  )
}

function VerdictReading({ study, report }: { study: Study; report: Report }) {
  return (
    <>
      <p className="text-sm">
        {report.chain.reason ? (
          <>
            <strong>{report.chain.label}.</strong> {report.chain.detail}
          </>
        ) : (
          report.title
        )}
      </p>
      {report.chain.valueLine && <p className="text-sm">{report.chain.valueLine}</p>}
      <Link className="text-link" href={`/studies/${study.id}/canvas?mode=report`}>
        Open the report
      </Link>
    </>
  )
}

function ValueSetup({ study, node }: { study: Study; node: ChainNode }) {
  const conversion = node.conversion ?? { kind: "none" as const }
  const [state, action, pending] = useActionState(setValueConversion, null)
  const { run, pending: joinPending } = useRunner()
  const rate = conversion.kind === "rate" ? conversion : null
  return (
    <form action={action} className="stack">
      <InfoButton
        label="Value rules"
        lines={["A rate comes from you, with a source and an owner.", "Values add into a total only when marked as not overlapping."]}
      />
      <input type="hidden" name="id" value={study.id} />
      <input type="hidden" name="metricId" value={node.metricId ?? study.primaryMetricId ?? ""} />
      <label className="field">
        <span>How value is read</span>
        <select className="input" name="kind" defaultValue={conversion.kind}>
          <option value="none">Not converted to money</option>
          <option value="dollars">Already in dollars</option>
          <option value="rate">Convert with a rate you supply</option>
        </select>
      </label>
      <div className="grid-2">
        <label className="field">
          <span>Rate amount</span>
          <input className="input" name="amount" type="number" min={0.01} step={0.01} defaultValue={rate?.amount ?? ""} />
        </label>
        <label className="field">
          <span>Unit</span>
          <input className="input" name="unit" defaultValue={rate?.unit ?? "hour"} />
        </label>
        <label className="field">
          <span>Source</span>
          <input className="input" name="source" defaultValue={rate?.source ?? ""} />
        </label>
        <label className="field">
          <span>Owner</span>
          <input className="input" name="owner" defaultValue={rate?.owner ?? ""} />
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input" name="date" type="date" defaultValue={rate?.date?.slice(0, 10) ?? ""} />
        </label>
      </div>
      {node.metricId !== study.primaryMetricId && study.design.locked && <p className="text-sm">{node.joinsValueTotal ? "Included in a total" : "Not included in a total"}</p>}
      {node.metricId !== study.primaryMetricId && !study.design.locked && (
        <label className="row text-sm">
          <input type="checkbox" checked={Boolean(node.joinsValueTotal)} disabled={joinPending} onChange={(event) => run(() => setJoinsValueTotal(study.id, node.id, event.target.checked))} />
          No overlap with the primary: include in a total
        </label>
      )}
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      <button className="btn" disabled={pending} type="submit">
        Save
      </button>
    </form>
  )
}

function SourceBlock({
  study,
  node,
  connections,
  pending,
  saved,
  save,
  run,
}: {
  study: Study
  node: ChainNode
  connections: Record<string, Connection>
  pending: boolean
  saved: boolean
  save: (field: string, value: string) => void
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  if (node.kind === "condition") {
    return (
      <section className="stack">
        <p className="kicker">Source</p>
        <p>Study owner</p>
      </section>
    )
  }
  if (node.kind === "experience") {
    return (
      <section className="stack">
        <p className="kicker">Source</p>
        <p>Employee check-in</p>
      </section>
    )
  }
  if (node.kind === "verdict") {
    return (
      <section className="stack">
        <p className="kicker">Source</p>
        <p>This study</p>
      </section>
    )
  }
  const choices = selectableSources(node.kind, connections)
  const known = sourceChoices(node.kind)
  const current = node.source?.adapterId
  const options = current && !choices.some((choice) => choice.id === current) ? [...choices, ...known.filter((choice) => choice.id === current)] : choices
  const anyAccount = known.some((choice) => !choice.csv && connections[choice.id]?.connected)
  return (
    <section className="stack">
      <p className="kicker">Source</p>
      <label className="field">
        <span className="sr-only">Source</span>
        <select className="input" value={sourceValue(node.source)} disabled={pending} onChange={(event) => save("source", event.target.value)}>
          <option value="">No source</option>
          {options.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
        {saved && <Saved />}
      </label>
      {!anyAccount && (
        <Link className="text-link" href="/settings?section=connectors">
          Connect in Settings
        </Link>
      )}
      <SourceUpload study={study} node={node} pending={pending} run={run} />
    </section>
  )
}

function SourceUpload({
  study,
  node,
  pending,
  run,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  const csv = node.source?.csv || node.source?.adapterId?.startsWith("csv-")
  if (node.kind === "investment" && csv) {
    return <UploadButton label="Upload spend CSV" disabled={pending} onFile={(file) => run(() => uploadSpend(study.id, file))} />
  }
  if (node.kind === "people" && node.worker === "agent") {
    return <UploadButton label="Upload agent CSV" disabled={pending} onFile={(file) => run(() => uploadAgents(study.id, file))} />
  }
  if (node.kind === "people" && csv) {
    return <UploadButton label="Upload org CSV" disabled={pending} onFile={(file) => run(() => uploadOrg(study.id, file))} />
  }
  if (node.kind === "use" && csv) {
    return <UploadButton label="Upload usage CSV" disabled={pending} onFile={(file) => run(() => uploadUsage(study.id, file))} />
  }
  if (node.kind === "outcome" && csv) {
    return <UploadButton label="Upload outcome CSV" disabled={pending} onFile={(file) => run(() => uploadOutcomes(study.id, file))} />
  }
  return null
}

function RunStatus({ study, node, report }: { study: Study; node: ChainNode; report: Report }) {
  const facts = runFacts(study, node, report)
  return (
    <section className="stack">
      <p className="kicker">Status</p>
      <p>
        <span className="kicker">Weeks received</span>
        <br />
        {facts.weeks}
      </p>
      <p>
        <span className="kicker">Latest value</span>
        <br />
        {facts.latest}
      </p>
      <p>
        <span className="kicker">Against its bar</span>
        <br />
        {facts.bar}
      </p>
    </section>
  )
}

function runFacts(study: Study, node: ChainNode, report: Report): { weeks: string; latest: string; bar: string } {
  const weeks = weekCounts(study)
  if (node.kind === "outcome" && node.metricId) {
    const metric = study.metrics.find((item) => item.id === node.metricId)
    const rows = study.outcomes.filter((point) => point.metricId === node.metricId).sort((a, b) => a.period.localeCompare(b.period))
    const last = rows[rows.length - 1]
    return {
      weeks: String(new Set(rows.map((row) => row.period)).size),
      latest: last && metric ? formatValue(last.value, metric.unit) : "None yet",
      bar: "No use bar",
    }
  }
  if (node.kind === "use" || node.kind === "people") {
    const rows = study.usage.filter((point) => !node.teamId || point.teamId === node.teamId).sort((a, b) => a.period.localeCompare(b.period))
    const last = rows[rows.length - 1]
    const headcount = node.headcount || study.teams.find((team) => team.id === node.teamId)?.headcount || 0
    const share = last && headcount > 0 ? last.activeUsers / headcount : null
    const bar = Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)
    return {
      weeks: String(new Set(rows.map((row) => row.period)).size),
      latest: share != null ? `${Math.round(share * 100)}% active` : last ? `${last.activeUsers} active` : node.kind === "people" ? `${headcount} people` : "None yet",
      bar: node.kind === "use" ? `${bar}%` : "No use bar on this group",
    }
  }
  if (node.kind === "investment") {
    const rows = [...study.usage].sort((a, b) => a.period.localeCompare(b.period))
    const last = rows[rows.length - 1]
    return {
      weeks: String(new Set(rows.map((row) => row.period)).size),
      latest: last ? formatMoney(last.seatCost + last.tokenCost) : "None yet",
      bar: node.annualCost != null ? formatMoney(node.annualCost) + " a year" : "No annual cost set",
    }
  }
  if (node.kind === "value") {
    const rate = node.conversion?.kind === "rate" ? node.conversion : null
    return {
      weeks: String(report.primary?.weeksPost ?? weeks.post),
      latest: rate ? `$${rate.amount} per ${rate.unit}` : node.conversion?.kind === "dollars" ? "Already in dollars" : "Not converted to money",
      bar: "No bar",
    }
  }
  if (node.kind === "condition") {
    return {
      weeks: "Not a weekly series",
      latest: node.met === true ? "Yes" : node.met === false ? "No" : "Not checked yet",
      bar: "No bar",
    }
  }
  if (node.kind === "experience") {
    const last = study.pulses[study.pulses.length - 1]
    const rate = last && last.invited > 0 ? last.responses / last.invited : null
    return {
      weeks: String(study.pulses.length),
      latest: last ? `${last.responses} of ${last.invited} replies` : "None yet",
      bar: rate == null ? "No replies yet" : `${Math.round(rate * 100)}% response`,
    }
  }
  return {
    weeks: String(report.primary?.weeksPost ?? weeks.post),
    latest: report.chain.reason ? report.chain.label : report.title,
    bar: "No bar",
  }
}

function headerStatus(study: Study, node: ChainNode, report: Report): string {
  if (node.kind === "people") {
    const arm = node.arm === "control" ? "Waits" : "Gets it first"
    return `${arm} · ${sourceFaceLabel(study, node)}`
  }
  if (node.kind === "use") return `Bar ${Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)}% · ${sourceFaceLabel(study, node)}`
  if (node.kind === "outcome") {
    const primary = node.primary || node.metricId === study.primaryMetricId
    return `${primary ? "Primary" : "Not primary"} · ${sourceFaceLabel(study, node)}`
  }
  if (node.kind === "investment") return sourceFaceLabel(study, node)
  if (node.kind === "condition") return node.met === true ? "Yes" : node.met === false ? "No" : "Not checked yet"
  if (node.kind === "experience") return node.channel === "slack" ? "Slack" : "Email"
  if (node.kind === "value") return node.conversion?.kind === "rate" ? "Rate" : node.conversion?.kind === "dollars" ? "Already in dollars" : "Not converted to money"
  return report.chain.reason ? report.chain.label : "No verdict yet"
}

function groupIsCompared(study: Study, outcome: ChainNode, group: ChainNode): boolean {
  const use = study.graph.nodes.find((item) => item.kind === "use" && item.teamId === group.teamId)
  const from = group.arm === "control" || !use ? group.id : use.id
  return study.graph.edges.some((edge) => edge.from === from && edge.to === outcome.id)
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="stack" style={{ gap: "0.65rem" }}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="kicker">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Saved() {
  return <span className="form-note">Saved</span>
}

function InlineName({ title, pending, onSave }: { title: string; pending: boolean; onSave: (value: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(title)
  const skip = useState({ current: false })[0]
  useEffect(() => setValue(title), [title])
  if (!editing) {
    return (
      <button type="button" className="inspector-name" onClick={() => setEditing(true)}>
        {title}
      </button>
    )
  }
  return (
    <input
      className="input"
      autoFocus
      value={value}
      disabled={pending}
      aria-label="Name"
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          skip.current = true
          if (value.trim() !== title) onSave(value)
          setEditing(false)
        }
        if (event.key === "Escape") {
          skip.current = true
          setValue(title)
          setEditing(false)
        }
      }}
      onBlur={() => {
        if (skip.current) {
          skip.current = false
          return
        }
        if (value.trim() !== title) onSave(value)
        setEditing(false)
      }}
    />
  )
}

function BlurField({
  label,
  value,
  onSave,
  saved,
  disabled,
  type = "text",
}: {
  label: string
  value: string
  onSave: (value: string) => void
  saved: boolean
  disabled: boolean
  type?: string
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <label className="field">
      <span>{label}</span>
      <input
        className="input"
        type={type}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== value) onSave(draft)
        }}
      />
      {saved && <Saved />}
    </label>
  )
}

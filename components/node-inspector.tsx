"use client"

import Link from "next/link"
import { useEffect, useRef, useState, useActionState } from "react"
import {
  acceptRole,
  applyDefaultValueRate,
  approveValueRate,
  askSomeoneToConnect,
  connectNodeSource,
  launchPulse,
  markNotice,
  quoteValueRate,
  recordOwnerDecision,
  requestFinanceRate,
  saveInspector,
  setCustomRole,
  setJoinsValueTotal,
  setValueConversion,
  uploadAgents,
  uploadOrg,
} from "@/app/actions"
import { InfoButton } from "@/components/info-button"
import { NoticeBody } from "@/components/notice"
import { OntologyFullView, RoleMatchView } from "@/components/role-match"
import { Status, UploadButton, useRunner } from "@/components/use-runner"
import { useCan, useGuest } from "@/components/viewer"
import { CONDITION_ITEMS, conditionQuestion, layerLabel } from "@/lib/chain"
import { sourceAdapter } from "@/lib/connectors"
import { usableSource } from "@/lib/connector/overlay"
import { liveAdapter } from "@/lib/connector/registry"
import { approvalLabel, costLineAnnual, costLineSource, rateSuggestions, totalAnnual, weeklyFromAnnual } from "@/lib/cost-value"
import { addDays, isPre, shortDate } from "@/lib/dates"
import { formatMoney, formatValue } from "@/lib/format"
import { sourceChoices, sourceFaceLabel, sourceOptionLabel, sourceValue } from "@/lib/node-source"
import { roleBalance, teamSlots } from "@/lib/org"
import type { Occupation } from "@/lib/ontology"
import { weekCounts } from "@/lib/progress"
import { getTemplate } from "@/lib/templates"
import type { Report } from "@/lib/analysis"
import type { CanvasMode } from "@/lib/status"
import type { ChainNode, Study, Team } from "@/lib/types"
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
        {sourceFaceLabel(study, node) === "No source yet" && <p className="text-sm text-muted">No source yet. Connect one or upload a file.</p>}
      </header>

      {!runMode && <Setup study={study} node={node} report={report} occupations={occupations} pending={pending} saved={saved} save={save} run={run} />}

      {!runMode && node.kind !== "value" && (
        <SourceBlock study={study} node={node} connections={connections} pending={pending} saved={saved === "source"} save={save} run={run} />
      )}

      {runMode && node.kind === "use" && <GroupConditions study={study} teamId={node.teamId ?? ""} pending={pending} run={run} />}
      {runMode && node.kind === "experience" && <ExperienceRun study={study} node={node} pending={pending} run={run} />}
      {runMode && node.kind !== "experience" && <RunStatus study={study} node={node} report={report} />}

      <Status error={error} warnings={warnings} />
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
  run,
}: {
  study: Study
  node: ChainNode
  report: Report
  occupations: Occupation[]
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  return (
    <section className="stack">
      <p className="kicker">Setup</p>
      {node.kind === "investment" && <InvestmentSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "people" && <PeopleSetup study={study} node={node} occupations={occupations} pending={pending} saved={saved} save={save} run={run} />}
      {node.kind === "use" && (
        <>
          <UseSetup study={study} node={node} pending={pending} saved={saved} save={save} />
          <GroupConditions study={study} teamId={node.teamId ?? ""} pending={pending} run={run} />
        </>
      )}
      {node.kind === "outcome" && <OutcomeSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "value" && <ValueSetup study={study} node={node} />}
      {node.kind === "condition" && <ConditionSetup study={study} node={node} pending={pending} saved={saved} save={save} />}
      {node.kind === "experience" && <ExperienceSetup study={study} node={node} pending={pending} saved={saved} save={save} run={run} />}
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
  const annual = totalAnnual(node)
  const rows: [string, string][] = [
    ["Tool", node.tool || study.tool],
    ["Vendor", node.vendor || "No vendor yet. Add it on Investment."],
    ["Investment type", study.investmentKind],
    ["Licenses", moneyLine(node, "licenses")],
    ["Usage", moneyLine(node, "usage")],
    ["Training and setup", moneyLine(node, "training")],
    ["Per year", formatMoney(annual)],
    ["Per week", formatMoney(weeklyFromAnnual(annual))],
    ["Seats", node.seats != null ? String(node.seats) : "No seat count yet. Add it on Investment."],
    ["Owner", study.owner],
    ["Go-live date", shortDate(study.design.rolloutDate)],
  ]
  if (locked) {
    return (
      <>
        <Facts rows={rows} />
        <RoleBalance study={study} />
      </>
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
      <CostLines node={node} pending={pending} saved={saved} save={save} />
      <BlurField label="Seats" value={node.seats != null ? String(node.seats) : ""} type="number" saved={saved === "seats"} disabled={pending} onSave={(value) => save("seats", value)} />
      <BlurField label="Owner" value={study.owner} saved={saved === "owner"} disabled={pending} onSave={(value) => save("owner", value)} />
      <label className="field">
        <span>Go-live date</span>
        <input className="input" type="date" defaultValue={study.design.rolloutDate} disabled={pending} onBlur={(event) => {
          if (event.target.value !== study.design.rolloutDate) save("rolloutDate", event.target.value)
        }} />
        {saved === "rolloutDate" && <Saved />}
      </label>
      <RoleBalance study={study} />
    </>
  )
}

function moneyLine(node: ChainNode, kind: "licenses" | "usage" | "training"): string {
  const amount = costLineAnnual(node, kind)
  const sourceId = costLineSource(node, kind)
  if (!amount && kind === "training") return "Not entered yet."
  if (!amount && kind === "usage") return "No usage cost yet. Connect a source or enter it."
  if (!amount) return "No license count yet. Connect a source or enter it."
  const source = sourceId ? sourceOptionLabel(sourceId) : kind === "training" ? "Entered on this study." : "Connect a source or enter it."
  return `${formatMoney(amount)}. ${source}`
}

function CostLines({
  node,
  pending,
  saved,
  save,
}: {
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
}) {
  const annual = totalAnnual(node)
  const lines = [
    ["licenses", "Licenses", "licenseAnnual"],
    ["usage", "Usage", "usageAnnual"],
    ["training", "Training and setup", "trainingAnnual"],
  ] as const
  return (
    <div className="stack">
      {lines.map(([kind, label, field]) => {
        const amount = costLineAnnual(node, kind)
        const sourceId = costLineSource(node, kind)
        return (
          <div key={kind} className="stack" style={{ gap: "0.15rem" }}>
            <BlurField label={label} value={amount ? String(amount) : ""} type="number" saved={saved === field} disabled={pending} onSave={(value) => save(field, value)} />
            <p className="text-sm text-muted">
              {sourceId
                ? sourceOptionLabel(sourceId)
                : !amount
                  ? kind === "training"
                    ? "Not entered yet."
                    : kind === "usage"
                      ? "No usage cost yet. Connect a source or enter it."
                      : "No license count yet. Connect a source or enter it."
                  : kind === "training"
                    ? "Entered on this study."
                    : "Connect a source or enter it."}
            </p>
          </div>
        )
      })}
      <p className="text-sm">{formatMoney(annual)} per year</p>
      <p className="text-sm">{formatMoney(weeklyFromAnnual(annual))} per week</p>
    </div>
  )
}

function RoleBalance({ study }: { study: Study }) {
  const balance = roleBalance(study)
  if (!balance) return null
  return (
    <div className="stack" style={{ gap: "0.25rem" }}>
      <p className="font-semibold">{balance.similar ? "Similar roles on both sides" : "Roles differ between the groups"}</p>
      {!balance.similar && <p className="text-sm">{balance.occupations.join(", ")}</p>}
    </div>
  )
}

function PeopleSetup({
  study,
  node,
  pending,
  saved,
  save,
  run,
}: {
  study: Study
  node: ChainNode
  occupations: Occupation[]
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  const team = study.teams.find((item) => item.id === node.teamId)
  const slots = team ? teamSlots(team) : []
  const locked = study.design.locked
  const arm = node.arm === "control" ? "control" : "treatment"
  const [full, setFull] = useState(false)
  const [customId, setCustomId] = useState<string | null>(null)
  const [roleName, setRoleName] = useState("")
  const [roleTasks, setRoleTasks] = useState("")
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
      <RoleBalance study={study} />
      <div className="stack">
        <p className="kicker">Titles</p>
        {slots.length === 0 && <p className="text-sm text-muted">No titles on this group.</p>}
        {slots.map((slot) => {
          const role = study.roles.find((item) => item.id === slot.roleId)
          if (!role) return null
          return (
            <article key={slot.roleId} className="stack">
              <p className="font-semibold">
                {role.title} <span className="text-sm text-muted">{slot.headcount} people</span>
              </p>
              <p className="kicker">How it matched</p>
              <RoleMatchView role={role} />
              {!locked && !role.reviewed && !role.custom && (
                <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => acceptRole(study.id, role.id))}>
                  Accept
                </button>
              )}
              {!locked && customId !== role.id && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setCustomId(role.id)
                    setRoleName(role.title)
                    setRoleTasks("")
                  }}
                >
                  Use my own definition
                </button>
              )}
              {!locked && customId === role.id && (
                <div className="stack">
                  <p className="font-semibold">Your own role</p>
                  <label className="field">
                    <span>Role name</span>
                    <input className="input" value={roleName} disabled={pending} onChange={(event) => setRoleName(event.target.value)} />
                  </label>
                  <label className="field">
                    <span>Tasks</span>
                    <textarea className="input" value={roleTasks} disabled={pending} placeholder="One task on each line" onChange={(event) => setRoleTasks(event.target.value)} />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        const result = await setCustomRole(study.id, role.id, roleName, roleTasks)
                        if (result.ok) setCustomId(null)
                        return result
                      })
                    }
                  >
                    Save
                  </button>
                </div>
              )}
            </article>
          )
        })}
        {slots.length > 0 && (
          <button type="button" className="btn btn-ghost" onClick={() => setFull(true)}>
            Open full view
          </button>
        )}
      </div>
      {full && <OntologyFullView study={study} onClose={() => setFull(false)} />}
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
          ["Use target", `${share}%`],
          ["What counts as use", counts],
          ["Cadence", node.cadence ?? "weekly"],
          ["Reason", node.thresholdReason || "No reason yet. Add one if the use target is more than 20 points from 50%."],
        ]}
      />
    )
  }
  return (
    <>
      <BlurField label="Use target, %" value={String(share)} type="number" saved={saved === "useShare"} disabled={pending} onSave={(value) => save("useShare", value)} />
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
  const stream = study.baselineFromStream && study.baselineFromStream.metricId === node.metricId ? study.baselineFromStream.streamName : "No matching baseline stream yet."
  if (!metric) return <p className="text-sm text-muted">This outcome has no metric.</p>
  return (
    <>
      {metric.addedAfterGoLive && <p className="text-sm text-muted">Added after go-live. Not used for the decision.</p>}
      {locked ? (
        <Facts
          rows={[
            ["Unit", metric.unit],
            ["Direction", metric.direction === "lower_better" ? "Lower is better" : "Higher is better"],
            ["How it is measured", metric.description || metric.sourceHint],
            ["Primary", node.primary || metric.id === study.primaryMetricId ? "Yes" : "No"],
            ["Compared on", compared.map((group) => group.title).join(", ") || "No groups yet. Add a team on the canvas."],
            ["Baseline weeks recorded", String(baselineWeeks)],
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
              ["Baseline weeks recorded", String(baselineWeeks)],
              ["Baseline stream", stream],
            ]}
          />
        </>
      )}
    </>
  )
}

function ConditionSetup({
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
  const item = CONDITION_ITEMS.find((entry) => entry.id === node.conditionId)
  const question = conditionQuestion(node.conditionId ?? "", study.tool)
  const groups = rolloutGroups(study)
  if (item?.kind === "rated") {
    return (
      <>
        <p className="font-semibold">{question}</p>
        <p className="text-sm text-muted">Asked in the check-in, from 1 to 5.</p>
        {groups.map((group) => (
          <p key={group.id} className="text-sm">
            <strong>{group.name}.</strong> {ratingLine(study, node, group.id)}
          </p>
        ))}
      </>
    )
  }
  return (
    <>
      <p className="font-semibold">{question}</p>
      {groups.map((group) => {
        const mark = node.marks?.find((entry) => entry.teamId === group.id)
        const answer = mark?.met === true ? "yes" : mark?.met === false ? "no" : "unset"
        return (
          <div key={group.id} className="stack">
            <p className="font-semibold">{group.name}</p>
            <div className="row">
              {(
                [
                  ["yes", "Yes"],
                  ["no", "No"],
                  ["unset", "Not checked yet"],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" className={answer === value ? "btn" : "btn btn-ghost"} disabled={pending} onClick={() => save("mark", `${group.id}|${value}`)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="field">
              <span>As of</span>
              <input
                className="input"
                type="date"
                defaultValue={mark?.asOf ?? ""}
                disabled={pending}
                onBlur={(event) => {
                  if (event.target.value !== (mark?.asOf ?? "")) save("markAsOf", `${group.id}|${event.target.value}`)
                }}
              />
            </label>
            <label className="field">
              <span>Note</span>
              <textarea
                className="input"
                defaultValue={mark?.note ?? ""}
                disabled={pending}
                onBlur={(event) => {
                  if (event.target.value.trim() !== (mark?.note ?? "")) save("markNote", `${group.id}|${event.target.value}`)
                }}
              />
            </label>
            {saved === "mark" && <Saved />}
          </div>
        )
      })}
    </>
  )
}

function ExperienceSetup({
  study,
  node,
  pending,
  saved,
  save,
  run,
}: {
  study: Study
  node: ChainNode
  pending: boolean
  saved: string | null
  save: (field: string, value: string) => void
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  const locked = study.design.locked
  const channel = node.channel ?? study.pulses[0]?.channel ?? "email"
  const sender = node.senderName || study.owner
  const groups = checkInGroups(study)
  const audience = new Set(node.audienceTeamIds ?? groups.map((group) => group.id))
  const baseline = node.baselineSendOn || addDays(study.design.rolloutDate, -7)
  const follow = node.followUpWeek === "mid" ? "Last measurement week, plus a mid-point" : "Last measurement week"
  const reminder = node.reminderDays ?? 3
  const [preview, setPreview] = useState(false)
  const [notice, setNotice] = useState(false)
  const questions = checkInQuestions(study)
  return (
    <>
      <div className="stack">
        <p className="kicker">Who receives it</p>
        {locked ? (
          <p className="text-sm">{groups.filter((group) => audience.has(group.id)).map((group) => group.name).join(", ") || "No groups"}</p>
        ) : (
          groups.map((group) => (
            <label key={group.id} className="row text-sm">
              <input type="checkbox" checked={audience.has(group.id)} disabled={pending} onChange={(event) => save("audience", `${group.id}|${event.target.checked ? "on" : "off"}`)} />
              {group.name}
              {group.arm === "control" ? " (waits)" : group.arm === "treatment" ? " (gets it first)" : ""}
            </label>
          ))
        )}
      </div>
      <div className="stack">
        <p className="kicker">Schedule</p>
        {locked ? (
          <Facts
            rows={[
              ["Baseline send", shortDate(baseline)],
              ["Follow-up", follow],
              ["Reminder", `After ${reminder} days`],
            ]}
          />
        ) : (
          <>
            <label className="field">
              <span>Baseline send date</span>
              <input className="input" type="date" defaultValue={baseline} disabled={pending} onBlur={(event) => {
                if (event.target.value !== (node.baselineSendOn ?? "")) save("baselineSendOn", event.target.value)
              }} />
            </label>
            <p className="text-sm">Before go-live.</p>
            <label className="field">
              <span>Follow-up</span>
              <select className="input" value={node.followUpWeek ?? "last"} disabled={pending} onChange={(event) => save("followUpWeek", event.target.value)}>
                <option value="last">Last measurement week</option>
                <option value="mid">Last measurement week, plus a mid-point</option>
              </select>
            </label>
            <BlurField label="Reminder after days" value={String(reminder)} type="number" saved={saved === "reminderDays"} disabled={pending} onSave={(value) => save("reminderDays", value)} />
          </>
        )}
      </div>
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
        <BlurField label="Sender name" value={sender} saved={saved === "sender"} disabled={pending} onSave={(value) => save("sender", value)} />
        {saved === "channel" && <Saved />}
      </div>
      <div className="stack">
        <p className="kicker">Questions</p>
        <ol className="stack" style={{ gap: "0.35rem" }}>
          {questions.map((question) => (
            <li key={question} className="text-sm">
              {question}
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-ghost" onClick={() => setPreview((open) => !open)}>
          Preview
        </button>
        {preview && <CheckInPreview study={study} node={node} questions={questions} />}
      </div>
      <div className="stack">
        <p className="kicker">Employee notice</p>
        <button type="button" className="btn btn-ghost" onClick={() => setNotice((open) => !open)}>
          Preview
        </button>
        {notice && (
          <div className="card">
            <NoticeBody company={study.company} study={study} />
          </div>
        )}
        {study.noticePlanned ? (
          <p className="text-sm">Sent {node.noticeSentAt ? shortDate(node.noticeSentAt) : ""}</p>
        ) : (
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => markNotice(study.id))}>
            Mark as sent
          </button>
        )}
      </div>
    </>
  )
}

function VerdictReading({ study, report }: { study: Study; report: Report }) {
  const { run, pending } = useRunner()
  const [choice, setChoice] = useState(report.ownerDecision?.choice ?? "keep")
  const [reason, setReason] = useState(report.ownerDecision?.reason ?? "")
  return (
    <>
      <p className="kicker">Reading</p>
      <p className="font-semibold">{report.readingLabel}</p>
      <p className="text-sm">
        {report.chain.reason ? (
          <>
            <strong>{report.chain.label}.</strong> {report.chain.detail}
          </>
        ) : (
          report.lede
        )}
      </p>
      {report.chain.valueLine && <p className="text-sm">{report.chain.valueLine}</p>}
      {report.goalLine && <p className="text-sm">{report.goalLine}</p>}
      <p className="kicker">Decision</p>
      {report.ownerDecision ? (
        <>
          <p className="font-semibold">{report.decisionLabel}</p>
          <p className="text-sm">
            {report.ownerDecision.by} on {report.ownerDecision.at.slice(0, 10)}
          </p>
          <p className="text-sm">{report.ownerDecision.reason}</p>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">No decision yet</p>
          <label className="field">
            <span>Choice</span>
            <select className="input" value={choice} disabled={pending} onChange={(event) => setChoice(event.target.value as typeof choice)}>
              <option value="keep">Keep</option>
              <option value="expand">Expand</option>
              <option value="cut">Cut</option>
              <option value="change">Change the rollout</option>
              <option value="extend">Extend the study</option>
            </select>
          </label>
          <label className="field">
            <span>Reason</span>
            <input className="input" value={reason} disabled={pending} onChange={(event) => setReason(event.target.value)} />
          </label>
          <button type="button" className="btn" disabled={pending} onClick={() => run(() => recordOwnerDecision(study.id, choice, reason))}>
            Record decision
          </button>
        </>
      )}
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
  const metricId = node.metricId ?? study.primaryMetricId ?? ""
  const [financeName, setFinanceName] = useState(rate?.owner ?? "")
  const [financeEmail, setFinanceEmail] = useState(rate?.financeEmail ?? "")
  const [documentName, setDocumentName] = useState(rate?.document ?? "")
  const [budget, setBudget] = useState("")
  const [tickets, setTickets] = useState("")
  const [dealSize, setDealSize] = useState("")
  const [margin, setMargin] = useState("")
  const suggestions = rateSuggestions(study.functionId)
  const status = rate ? approvalLabel(rate) ?? "Not yet approved" : null
  return (
    <form action={action} className="stack">
      <InfoButton
        label="Value rules"
        lines={["A rate can start as a labeled default. Finance approves it, or changes it.", "Values add into a total only when marked as not overlapping."]}
      />
      <input type="hidden" name="id" value={study.id} />
      <input type="hidden" name="metricId" value={metricId} />
      <label className="field">
        <span>How value is read</span>
        <select className="input" name="kind" defaultValue={conversion.kind}>
          <option value="none">Not converted to money</option>
          <option value="dollars">Already in dollars</option>
          <option value="rate">Convert with a rate you supply</option>
        </select>
      </label>
      {suggestions.map((item) => (
        <div key={item.id} className="stack" style={{ gap: "0.25rem" }}>
          <p className="text-sm">
            <strong>{item.label}.</strong> {item.detail}
          </p>
          {item.id === "hour" && (
            <button type="button" className="btn btn-ghost" disabled={pending || joinPending} onClick={() => run(() => applyDefaultValueRate(study.id, metricId))}>
              Use this default
            </button>
          )}
          {item.id === "ticket" && (
            <div className="grid-2">
              <label className="field">
                <span>Support budget</span>
                <input className="input" type="number" min={0} value={budget} onChange={(event) => setBudget(event.target.value)} />
              </label>
              <label className="field">
                <span>Tickets</span>
                <input className="input" type="number" min={1} value={tickets} onChange={(event) => setTickets(event.target.value)} />
              </label>
              <button type="button" className="btn btn-ghost" disabled={pending || joinPending} onClick={() => run(() => quoteValueRate(study.id, metricId, "ticket", budget, tickets))}>
                Use this suggestion
              </button>
            </div>
          )}
          {item.id === "deal" && (
            <div className="grid-2">
              <label className="field">
                <span>Average deal size</span>
                <input className="input" type="number" min={0} value={dealSize} onChange={(event) => setDealSize(event.target.value)} />
              </label>
              <label className="field">
                <span>Margin percent</span>
                <input className="input" type="number" min={1} max={100} value={margin} onChange={(event) => setMargin(event.target.value)} />
              </label>
              <button type="button" className="btn btn-ghost" disabled={pending || joinPending} onClick={() => run(() => quoteValueRate(study.id, metricId, "deal", dealSize, margin))}>
                Use this suggestion
              </button>
            </div>
          )}
        </div>
      ))}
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
      {status && <p className="text-sm">{status}</p>}
      <div className="stack">
        <p className="kicker">Request from finance</p>
        <label className="field">
          <span>Finance owner</span>
          <input className="input" value={financeName} onChange={(event) => setFinanceName(event.target.value)} />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" value={financeEmail} onChange={(event) => setFinanceEmail(event.target.value)} />
        </label>
        <button type="button" className="btn btn-ghost" disabled={pending || joinPending} onClick={() => run(() => requestFinanceRate(study.id, metricId, financeName, financeEmail))}>
          Send the request
        </button>
        <label className="field">
          <span>Source document</span>
          <input className="input" value={documentName} onChange={(event) => setDocumentName(event.target.value)} />
        </label>
        <button type="button" className="btn" disabled={pending || joinPending || !rate} onClick={() => run(() => approveValueRate(study.id, metricId, documentName))}>
          Approve
        </button>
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
  // A client company sees only sources that deliver data now; the Sample company shows the whole catalog.
  const options = sourceChoices(node.kind).filter((choice) => study.demo || usableSource(choice.id))
  const savedValue = sourceValue(node.source)
  const health = node.source?.connectionId ? connections[node.source.adapterId]?.health : undefined
  const [draft, setDraft] = useState<string | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const openedPreset = useRef(false)
  useEffect(() => {
    if (draft != null && draft === savedValue) setDraft(null)
  }, [draft, savedValue])
  useEffect(() => {
    if (openedPreset.current) return
    const adapterId = node.source?.adapterId
    if (!adapterId || node.source?.csv || node.source?.connectionId) return
    openedPreset.current = true
    setPendingId(adapterId)
  }, [node.source])
  function choose(id: string) {
    if (!id) {
      save("source", "")
      return
    }
    const source = sourceAdapter(id)
    const connected = connections[id]?.connected === true
    if (source && connected && source.method !== "contract" && source.method !== "warehouse" && source.method !== "file") {
      setDraft(id)
      save("source", id)
      return
    }
    if (source) {
      setPendingId(id)
      return
    }
    setDraft(id)
    save("source", id)
  }
  return (
    <section className="stack">
      <p className="kicker">Source</p>
      <label className="field">
        <span className="sr-only">Source</span>
        <select className="input" value={draft ?? savedValue} disabled={pending} onChange={(event) => choose(event.target.value)}>
          <option value="">No source yet. Connect one or upload a file.</option>
          {options.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
        {saved && <Saved />}
      </label>
      {health && (
        <p className="text-sm">
          <span className="status">
            <span className={health.lastError ? "status-dot warn" : "status-dot good"} aria-hidden />
            {health.lastError
              ? `Sync failed${health.lastAttemptAt ? ` ${shortDate(health.lastAttemptAt)}` : ""}. ${health.lastError}`
              : health.lastSyncedAt
                ? `Synced ${shortDate(health.lastSyncedAt)}`
                : "Waiting for the first sync"}
          </span>
        </p>
      )}
      <SourceUpload study={study} node={node} pending={pending} run={run} />
      {node.source?.alsoAdapterId && (
        <p className="text-sm">
          Tool use after training: {sourceOptionLabel(node.source.alsoAdapterId)}
          {!node.source.alsoConnectionId && !node.source.alsoAdapterId.startsWith("csv-") && (
            <>
              {" "}
              <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setPendingId(node.source?.alsoAdapterId ?? null)}>
                Connect
              </button>
            </>
          )}
        </p>
      )}
      {pendingId && (
        <ConnectDialog
          studyId={study.id}
          nodeId={node.id}
          adapterId={pendingId}
          pending={pending}
          onClose={() => setPendingId(null)}
          run={run}
        />
      )}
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
    return <DataLink source="spend" label="Add a spend file" />
  }
  if (node.kind === "people" && node.worker === "agent") {
    return <UploadButton label="Upload agent CSV" disabled={pending} onFile={(file) => run(() => uploadAgents(study.id, file))} />
  }
  if (node.kind === "people" && csv) {
    return <UploadButton label="Upload org CSV" disabled={pending} onFile={(file) => run(() => uploadOrg(study.id, file))} />
  }
  if (node.kind === "use" && csv) {
    return <DataLink source="usage" label="Add a usage file" />
  }
  if (node.kind === "outcome" && csv) {
    return <DataLink source="outcomes" label="Add an outcomes file" />
  }
  return null
}

/** Measurement files go through the Data page, where they are mapped, checked and kept in the upload history. */
function DataLink({ source, label }: { source: "spend" | "usage" | "outcomes"; label: string }) {
  const guest = useGuest()
  const canUpload = useCan("data.upload")
  if (guest || !canUpload) return null
  return (
    <Link href={`/data?source=${source}`} className="btn btn-ghost">
      {label}
    </Link>
  )
}

function RunStatus({ study, node, report }: { study: Study; node: ChainNode; report: Report }) {
  const facts = runFacts(study, node, report)
  return (
    <section className="stack">
      <p className="kicker">Status</p>
      <p>
        <span className="kicker">Measurement weeks</span>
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
      weeks: String(weeks.post),
      latest: last && metric ? `${formatValue(last.value, metric.unit)}${metric.unit && metric.unit !== "share" && metric.unit !== "score" && metric.unit !== "dollars" ? ` ${metric.unit}` : ""}` : "No outcome yet. Add it in Outcomes.",
      bar: `Smallest change worth paying for: ${Math.round(study.design.practicalEffectPct * 100)}%`,
    }
  }
  if (node.kind === "use" || node.kind === "people") {
    const usageRows = study.usage.filter((point) => !node.teamId || point.teamId === node.teamId).sort((a, b) => a.period.localeCompare(b.period))
    const agentRows = study.agents.filter((point) => !node.teamId || point.teamId === node.teamId).sort((a, b) => a.period.localeCompare(b.period))
    const rows = usageRows.length > 0 ? usageRows : agentRows
    const lastUsage = usageRows[usageRows.length - 1]
    const lastAgent = agentRows[agentRows.length - 1]
    const headcount = node.headcount || study.teams.find((team) => team.id === node.teamId)?.headcount || 0
    const share = lastUsage && headcount > 0 ? lastUsage.activeUsers / headcount : null
    const bar = Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)
    const weekCount = rows.length > 0 ? new Set(rows.map((row) => row.period)).size : weeks.post
    return {
      weeks: String(weekCount),
      latest:
        share != null
          ? `${Math.round(share * 100)}% active`
          : lastUsage
            ? `${lastUsage.activeUsers} active`
            : lastAgent
              ? `${lastAgent.units} work items`
              : node.kind === "people"
                ? `${headcount} people`
                : "No use yet. Connect a source or upload a file.",
      bar: node.kind === "use" ? `${bar}% of people in a typical week` : "The use target is on the Use block.",
    }
  }
  if (node.kind === "investment") {
    const usageRows = [...study.usage].sort((a, b) => a.period.localeCompare(b.period))
    const agentRows = [...study.agents].sort((a, b) => a.period.localeCompare(b.period))
    const lastUsage = usageRows[usageRows.length - 1]
    const lastAgent = agentRows[agentRows.length - 1]
    const annual = node.annualCost ?? (node.costLines ?? []).reduce((sum, line) => sum + line.annual, 0)
    return {
      weeks: String(weeks.post),
      latest: lastUsage
        ? formatMoney(lastUsage.seatCost + lastUsage.tokenCost)
        : lastAgent
          ? formatMoney(lastAgent.spend)
          : "No spend yet. Add it on Investment.",
      bar: annual > 0 ? formatMoney(annual) + " a year" : "No annual contract yet, so spend can't be compared with plan.",
    }
  }
  if (node.kind === "value") {
    const rate = node.conversion?.kind === "rate" ? node.conversion : null
    return {
      weeks: String(report.primary?.weeksPost ?? weeks.post),
      latest: rate ? `$${rate.amount} per ${rate.unit}` : node.conversion?.kind === "dollars" ? "Already in dollars" : "Not converted to money",
      bar: "The bar is the smallest change in the main outcome. Set it before go-live.",
    }
  }
  if (node.kind === "condition") {
    const item = CONDITION_ITEMS.find((entry) => entry.id === node.conditionId)
    const latest = item?.kind === "rated" ? ratingSummary(study, node) : factSummary(node)
    return {
      weeks: "Not a weekly series",
      latest,
      bar: "Conditions do not have a bar.",
    }
  }
  if (node.kind === "experience") {
    const last = study.pulses[study.pulses.length - 1]
    const rate = last && last.invited > 0 ? last.responses / last.invited : null
    return {
      weeks: String(study.pulses.length),
      latest: last ? `${last.responses} of ${last.invited} replies` : "No check-in yet. Add check-in results.",
      bar: rate == null ? "No replies yet" : `${Math.round(rate * 100)}% response`,
    }
  }
  return {
    weeks: String(report.primary?.weeksPost ?? weeks.post),
    latest: report.chain.reason ? report.chain.label : report.title,
    bar: "No bar yet. Set the smallest change worth paying for before go-live.",
  }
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

function ConnectDialog({
  studyId,
  nodeId,
  adapterId,
  pending,
  onClose,
  run,
}: {
  studyId: string
  nodeId: string
  adapterId: string
  pending: boolean
  onClose: () => void
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  const source = sourceAdapter(adapterId)
  const method = source?.method ?? "admin-key"
  const [credential, setCredential] = useState("")
  const [price, setPrice] = useState("")
  const [seats, setSeats] = useState("")
  const [startDate, setStartDate] = useState("")
  const [renewalDate, setRenewalDate] = useState("")
  const [fileName, setFileName] = useState("")
  const [warehouseAccount, setWarehouseAccount] = useState("")
  const [warehouseRole, setWarehouseRole] = useState("")
  const [warehouseTable, setWarehouseTable] = useState("")
  const [adminName, setAdminName] = useState("")
  const [adminEmail, setAdminEmail] = useState("")
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const live = liveAdapter(adapterId)
  function submit() {
    run(async () => {
      const result = await connectNodeSource(studyId, nodeId, adapterId, {
        credential,
        pricePerSeatMonth: price,
        seats,
        startDate,
        renewalDate,
        fileName,
        warehouseAccount,
        warehouseRole,
        warehouseTable,
      })
      setDialogError(result.ok ? null : result.error)
      if (result.ok) onClose()
      return result
    })
  }
  return (
    <div className="confirm-backdrop" role="presentation">
      <form
        className="confirm-dialog stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-title"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2 id="connect-title" className="font-semibold">
          Connect {sourceOptionLabel(adapterId)}
        </h2>
        {dialogError && (
          <p className="form-error" role="alert">
            {dialogError}
          </p>
        )}
        {method === "sign-in" && (
          <>
            <p className="text-sm">
              Read-only access: {source?.access} An admin with the {source?.adminRole} role signs in. This demo records the connection.
            </p>
            <button className="btn" type="submit" disabled={pending}>
              Sign in with {source?.provider ?? sourceOptionLabel(adapterId)}
            </button>
          </>
        )}
        {method === "app-install" && live && (
          <>
            <ol className="data-steps">
              {live.setup.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <ul className="data-steps text-muted">
              {live.permissions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className="text-sm">After installing, you come back to the Data page. Then choose {sourceOptionLabel(adapterId)} for this block again.</p>
            <a className="btn" href="/api/github/install">
              Install on {live.vendor}
            </a>
          </>
        )}
        {method === "admin-key" && (
          <>
            {live ? (
              <>
                <ol className="data-steps">
                  {live.setup.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ol>
                <ul className="data-steps text-muted">
                  {live.permissions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm">{source?.keyHint?.startsWith("Connect your") ? source.keyHint : `Where to find it: ${source?.keyHint}`}</p>
            )}
            <label className="field">
              <span>Key</span>
              <input className="input" type="password" value={credential} disabled={pending} autoComplete="off" onChange={(event) => setCredential(event.target.value)} />
            </label>
            <button className="btn" type="submit" disabled={pending}>
              Connect
            </button>
          </>
        )}
        {method === "contract" && (
          <>
            <label className="field">
              <span>Price per seat per month</span>
              <input className="input" type="number" min={0} step="0.01" value={price} disabled={pending} onChange={(event) => setPrice(event.target.value)} />
            </label>
            <label className="field">
              <span>Seats</span>
              <input className="input" type="number" min={1} value={seats} disabled={pending} onChange={(event) => setSeats(event.target.value)} />
            </label>
            <label className="field">
              <span>Start date</span>
              <input className="input" type="date" value={startDate} disabled={pending} onChange={(event) => setStartDate(event.target.value)} />
            </label>
            <label className="field">
              <span>Renewal date</span>
              <input className="input" type="date" value={renewalDate} disabled={pending} onChange={(event) => setRenewalDate(event.target.value)} />
            </label>
            <label className="field">
              <span>Contract or invoice</span>
              <input
                className="input"
                type="file"
                disabled={pending}
                onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
              />
            </label>
            <button className="btn" type="submit" disabled={pending}>
              Save contract
            </button>
          </>
        )}
        {method === "warehouse" && (
          <>
            <label className="field">
              <span>Account</span>
              <input className="input" value={warehouseAccount} disabled={pending} onChange={(event) => setWarehouseAccount(event.target.value)} />
            </label>
            <label className="field">
              <span>Read-only role</span>
              <input className="input" value={warehouseRole} disabled={pending} onChange={(event) => setWarehouseRole(event.target.value)} />
            </label>
            <label className="field">
              <span>Table</span>
              <input className="input" value={warehouseTable} disabled={pending} onChange={(event) => setWarehouseTable(event.target.value)} />
            </label>
            <button className="btn" type="submit" disabled={pending}>
              Connect
            </button>
          </>
        )}
        {method === "file" && (
          <>
            <p className="text-sm">Upload a file now. To send one every week, make a file drop link on the Data page.</p>
            <button className="btn" type="submit" disabled={pending}>
              Use a file
            </button>
          </>
        )}
        <div className="stack">
          <p className="kicker">Ask someone else to connect</p>
          <label className="field">
            <span>Admin name</span>
            <input className="input" value={adminName} disabled={pending} onChange={(event) => setAdminName(event.target.value)} />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" value={adminEmail} disabled={pending} onChange={(event) => setAdminEmail(event.target.value)} />
          </label>
          <button
            className="btn btn-ghost"
            type="button"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const result = await askSomeoneToConnect(studyId, nodeId, adapterId, adminName, adminEmail)
                setDialogError(result.ok ? null : result.error)
                if (result.ok && "link" in result) {
                  setLink(result.link)
                  return { ok: true }
                }
                if (result.ok) onClose()
                return result
              })
            }
          >
            {live ? "Make link" : "Send a link"}
          </button>
          {link && (
            <div className="stack">
              <p className="text-sm">
                Send this link to {adminName.trim() || "them"} yourself. It works once, for a week. The block shows who it waits for until they connect.
              </p>
              <code className="data-code">{link}</code>
              <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          )}
        </div>
        <button className="btn btn-ghost" type="button" onClick={onClose}>
          Cancel
        </button>
      </form>
    </div>
  )
}

function GroupConditions({
  study,
  teamId,
  pending,
  run,
}: {
  study: Study
  teamId: string
  pending: boolean
  run: (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void
}) {
  const group = study.teams.find((item) => item.id === teamId)
  return (
    <section className="stack">
      <p className="kicker">Conditions</p>
      <p className="text-sm">{group?.name ?? "This group"}</p>
      {CONDITION_ITEMS.map((item) => {
        const node = study.graph.nodes.find((entry) => entry.kind === "condition" && entry.conditionId === item.id)
        if (!node) return null
        if (item.kind === "rated") {
          return (
            <p key={item.id} className="text-sm">
              <strong>{item.title}.</strong> {ratingLine(study, node, teamId)}
            </p>
          )
        }
        const mark = node.marks?.find((entry) => entry.teamId === teamId)
        const answer = mark?.met === true ? "yes" : mark?.met === false ? "no" : "unset"
        return (
          <div key={item.id} className="stack">
            <p className="text-sm">{conditionQuestion(item.id, study.tool)}</p>
            <div className="row">
              {(
                [
                  ["yes", "Yes"],
                  ["no", "No"],
                  ["unset", "Not checked yet"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={answer === value ? "btn" : "btn btn-ghost"}
                  disabled={pending}
                  onClick={() => run(() => saveInspector(study.id, node.id, "mark", `${teamId}|${value}`))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}

function ExperienceRun({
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
  const wave = study.pulses[study.pulses.length - 1]
  const groups = checkInGroups(study).filter((group) => !node.audienceTeamIds || node.audienceTeamIds.includes(group.id))
  const invited = wave?.invited || groups.reduce((sum, group) => sum + group.headcount, 0)
  const rate = wave && wave.invited > 0 ? Math.round((wave.responses / wave.invited) * 100) : null
  const channel = node.channel ?? wave?.channel ?? "email"
  return (
    <section className="stack">
      <p className="kicker">Status</p>
      {groups.map((group) => {
        if (group.headcount < study.privacyFloor) {
          return (
            <p key={group.id} className="text-sm">
              <strong>{group.name}.</strong> Hidden
            </p>
          )
        }
        const replies = wave ? Math.round(wave.responses * (group.headcount / Math.max(1, invited))) : 0
        return (
          <p key={group.id} className="text-sm">
            <strong>{group.name}.</strong> {wave ? `${replies} of ${group.headcount} replies` : "No replies yet"}
          </p>
        )
      })}
      <p className="text-sm">
        <span className="kicker">Response rate</span>
        <br />
        {rate == null ? "No replies yet" : `${rate}%`}
      </p>
      <p className="text-sm">
        <span className="kicker">Next send</span>
        <br />
        {nextSend(study, node)}
      </p>
      <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => launchPulse(study.id, channel))}>
        Add check-in results
      </button>
    </section>
  )
}

function CheckInPreview({ study, node, questions }: { study: Study; node: ChainNode; questions: string[] }) {
  const channel = node.channel ?? "email"
  const sender = node.senderName || study.owner
  return (
    <article className="card stack text-sm">
      <p>From {sender}</p>
      <p>{channel === "slack" ? "Slack message" : "Email"}</p>
      {questions.map((question, index) => (
        <p key={question}>
          {index + 1}. {question}
        </p>
      ))}
      <p>Reply from 1, strongly disagree, to 5, strongly agree.</p>
    </article>
  )
}

function checkInQuestions(study: Study): string[] {
  const tool = study.tool || "the tool"
  const pulse = getTemplate(study.functionId).pulse.map((item) => item.text.replaceAll("[tool]", tool))
  const rated = CONDITION_ITEMS.filter((item) => item.kind === "rated").map((item) => conditionQuestion(item.id, tool))
  return [...pulse, ...rated]
}

function checkInGroups(study: Study): Team[] {
  const eligible = study.teams.filter((team) => team.headcount >= study.privacyFloor)
  const assigned = eligible.filter((team) => team.arm === "treatment" || team.arm === "control")
  return assigned.length > 0 ? assigned : eligible
}

function rolloutGroups(study: Study): Team[] {
  return study.teams.filter((team) => team.arm === "treatment" && team.headcount >= study.privacyFloor)
}

function ratingLine(study: Study, node: ChainNode, teamId?: string): string {
  const rating = node.ratings?.find((item) => !teamId || item.teamId === teamId)
  if (!rating) return "No replies yet"
  if (rating.n < study.privacyFloor) return "Hidden"
  return `${rating.mean.toFixed(1)} from ${rating.n} replies`
}

function ratingSummary(study: Study, node: ChainNode): string {
  const groups = rolloutGroups(study)
  if (!node.ratings?.length) return "No replies yet"
  return groups.map((group) => `${group.name}: ${ratingLine(study, node, group.id)}`).join(", ")
}

function factSummary(node: ChainNode): string {
  const marks = node.marks ?? []
  if (marks.length === 0 || marks.every((mark) => mark.met == null)) return "Not checked yet"
  if (marks.every((mark) => mark.met === true)) return "Yes"
  if (marks.every((mark) => mark.met === false)) return "No"
  return "Answers differ"
}

function nextSend(study: Study, node: ChainNode): string {
  const rollout = study.design.rolloutDate
  const baseline = node.baselineSendOn || addDays(rollout, -7)
  if (!study.pulses.some((wave) => wave.kind === "baseline")) return shortDate(baseline)
  if (study.pulses.some((wave) => wave.kind === "followup")) return "No send scheduled"
  const posts = Math.max(1, study.design.plannedPostWeeks)
  const week = node.followUpWeek === "mid" ? Math.max(1, Math.round((posts - 1) / 2)) : posts - 1
  return shortDate(addDays(rollout, week * 7))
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

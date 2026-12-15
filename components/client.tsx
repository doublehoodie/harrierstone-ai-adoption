"use client"

import { useActionState, useState } from "react"
import { chainTemplate } from "@/lib/chain-templates"
import type { CustomTemplate } from "@/lib/workspace"
import { TemplatePicker } from "@/components/template-picker"
import {
  acceptHighConfidence,
  acceptRole,
  addCustomMetric,
  applyProposal,
  createStudy,
  generateBaseline,
  generateMeasurement,
  launchPulse,
  markNotice,
  resetDemoStudies,
  setArm,
  setAssumptions,
  setBaselinePlan,
  setCondition,
  setPrimary,
  setRoleMapping,
  skipPulse,
  toggleMetric,
  updateDesign,
  updateSetup,
  uploadAgents,
  uploadOrg,
  uploadOutcomes,
  uploadSpend,
  uploadUsage,
  useSampleOrg,
} from "@/app/actions"
import { FieldConnectors } from "@/components/field-connectors"
import { InfoButton } from "@/components/info-button"
import { Status, UploadButton, useRunner } from "@/components/use-runner"
import { sourcesFor } from "@/lib/connectors"
import { shortDate } from "@/lib/dates"
import { formatPct } from "@/lib/format"
import {
  baselineCountdown,
  baselineMode,
  DEFAULT_BASELINE_WEEKS,
  MIN_BASELINE_WEEKS,
  plannedBaselineWeeks,
  shortBaselineFlag,
  weekCounts,
} from "@/lib/progress"
import type { ActionResult } from "@/lib/result"
import { CONDITION_ITEMS } from "@/lib/chain"
import type { Occupation } from "@/lib/ontology"
import { STUDY_QUESTIONS, questionLabel } from "@/lib/starters"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { Arm, Study, Template } from "@/lib/types"
import type { Connection } from "@/lib/workspace"

const empty: ActionResult | null = null

export function PrintButton() {
  return (
    <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
      Save as PDF
    </button>
  )
}

export function ResetSampleData() {
  const { run, pending, error } = useRunner()
  return (
    <div className="stack">
      <p className="text-sm text-muted">Replace the sample studies and sample portfolio with a fresh copy. Studies you created stay.</p>
      <div>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending}
          onClick={() => {
            if (!confirm("Reset the sample studies and the sample portfolio? Studies you created stay.")) return
            run(() => resetDemoStudies())
          }}
        >
          {pending ? "Resetting…" : "Reset sample data"}
        </button>
        {error && <p className="form-error mt-2">{error}</p>}
      </div>
    </div>
  )
}

export function NewStudyForm({
  defaultDate,
  investment = null,
  savedTemplates = [],
  customTemplates = [],
  categories = [],
  labels = {},
  presetId = null,
}: {
  defaultDate: string
  savedTemplates?: { id: string; name: string; blurb: string; kinds: import("@/lib/types").ChainNodeKind[]; functionId?: string; investmentKind?: string; question?: string | null; category?: string }[]
  customTemplates?: CustomTemplate[]
  categories?: { id: string; label: string }[]
  labels?: Record<string, string>
  presetId?: string | null
  investment?: {
    id: string
    tool: string
    vendor: string
    kind: string
    functionId: string
    seats: number
    costAnnual: number
    owner: string
    teamIds: string[]
    name: string
    hasBaseline: boolean
    baselineNames: string[]
    teamNames: string[]
  } | null
}) {
  const [state, action, pending] = useActionState(createStudy, empty)
  const [templateId, setTemplateId] = useState(presetId ?? "")
  const [functionChoice, setFunctionChoice] = useState(investment?.functionId ?? "")
  const [toolChoice, setToolChoice] = useState(investment?.tool ?? "")
  const custom = customTemplates.find((item) => item.id === templateId)
  const builtin = chainTemplate(templateId) ?? (custom ? chainTemplate(custom.baseId) : undefined)
  const saved = savedTemplates.find((item) => item.id === templateId)
  const chosen = Boolean(templateId)
  const kind = builtin?.investmentKind ?? saved?.investmentKind ?? investment?.kind ?? "seats"
  const fixedFunction = builtin?.functionId ?? (saved?.functionId || (investment ? investment.functionId : ""))
  const needsFunction = chosen && !fixedFunction
  const questionFromTemplate = builtin?.question ?? saved?.question ?? "work_metric"
  const tools = builtin?.tools
  const toolName = investment?.tool || toolChoice
  return (
    <form action={action} className="stack">
      <TemplatePicker saved={savedTemplates} custom={customTemplates} categories={categories} labels={labels} selectedId={templateId} onSelect={setTemplateId} />
      {chosen && <input type="hidden" name="templateId" value={templateId} />}
      <input type="hidden" name="rolloutDate" value={defaultDate} />
      <input type="hidden" name="owner" value={investment?.owner || "Study owner"} />
      <input type="hidden" name="name" value={investment?.name || toolName || builtin?.name || "Study"} />
      <input
        type="hidden"
        name="population"
        value={investment?.teamNames.length ? investment.teamNames.join(", ") : "The people in this rollout"}
      />
      <input type="hidden" name="investmentKind" value={kind} />
      <input type="hidden" name="question" value={questionFromTemplate} />
      {fixedFunction && <input type="hidden" name="functionId" value={fixedFunction} />}
      {investment && <input type="hidden" name="portfolioInvestmentId" value={investment.id} />}
      {investment && <input type="hidden" name="vendor" value={investment.vendor} />}
      {investment && <input type="hidden" name="seats" value={String(investment.seats)} />}
      {investment && <input type="hidden" name="costAnnual" value={String(investment.costAnnual)} />}
      {investment && <input type="hidden" name="teamIds" value={investment.teamIds.join(",")} />}
      {chosen && needsFunction && (
        <label className="field">
          <span>Function</span>
          <select className="input" name="functionId" required value={functionChoice} onChange={(event) => setFunctionChoice(event.target.value)}>
            <option value="" disabled>
              Choose…
            </option>
            {(Object.entries(FUNCTION_LABEL) as [string, string][]).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {chosen && (
        <label className="field">
          <span>Tool</span>
          {tools && !investment ? (
            <select className="input" name="tool" required value={toolChoice} onChange={(event) => setToolChoice(event.target.value)}>
              <option value="" disabled>
                Choose…
              </option>
              {tools.map((item) => (
                <option key={item.source} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : (
            <input className="input" name="tool" required placeholder="Cursor" value={investment ? investment.tool : toolChoice} readOnly={Boolean(investment)} onChange={(event) => setToolChoice(event.target.value)} />
          )}
        </label>
      )}
      {chosen && (
      <label className="field">
        <span>Describe the rollout in one sentence</span>
        <textarea
          className="input"
          name="summary"
          required
          placeholder="Cursor for platform engineering. Hold mobile and security back."
          defaultValue={investment ? `${investment.tool} for ${investment.teamNames.join(", ") || "the listed teams"}.` : undefined}
        />
      </label>
      )}
      {chosen && state && !state.ok && <p className="form-error">{state.error}</p>}
      {chosen && (
      <button className="btn" disabled={pending} type="submit">
        {pending ? "Opening…" : "Open starter on the canvas"}
      </button>
      )}
    </form>
  )
}

function FactList({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="stack" style={{ gap: "0.65rem" }}>
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="kicker">{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const ROLLOUT_LABEL = {
  comparison: "Hold a group back",
  staggered: "Give it to them later",
  before_after: "Everyone at once",
} as const

const ARM_LABEL = { treatment: "Gets it first", control: "Waits", unassigned: "Left out" } as const

export function SetupForm({ study }: { study: Study }) {
  const [state, action, pending] = useActionState(updateSetup, empty)
  if (study.design.locked) {
    return (
      <FactList
        rows={[
          { label: "Study name", value: study.name },
          { label: "Tool or agent", value: study.tool },
          { label: "Who it covers", value: study.population },
          { label: "Owner", value: study.owner },
          { label: "Rollout date", value: shortDate(study.design.rolloutDate) },
          { label: "Function", value: FUNCTION_LABEL[study.functionId] },
          { label: "Investment", value: study.investmentKind },
          { label: "Question", value: questionLabel(study.question) },
          { label: "What is being rolled out", value: study.summary || "No description yet. Add it in study settings." },
          { label: "Privacy floor", value: String(study.privacyFloor) },
        ]}
      />
    )
  }
  return (
    <form action={action} className="stack">
      <input type="hidden" name="id" value={study.id} />
      <StudyFields study={study} />
      <label className="field">
        <span>Privacy floor (min 5)</span>
        <input className="input" name="privacyFloor" type="number" min={5} defaultValue={study.privacyFloor} />
      </label>
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      {state?.ok && <p className="form-note">Saved.</p>}
      <div className="row">
        <button className="btn" disabled={pending} type="submit">
          {pending ? "Saving…" : "Save setup"}
        </button>
      </div>
    </form>
  )
}

function StudyFields({
  study,
  defaultDate,
  requireQuestion = false,
}: {
  study?: Study
  defaultDate?: string
  requireQuestion?: boolean
}) {
  return (
    <>
      <div className="grid-2">
        <label className="field">
          <span>Study name</span>
          <input className="input" name="name" required defaultValue={study?.name ?? ""} />
        </label>
        <label className="field">
          <span>Tool or agent</span>
          <input className="input" name="tool" required defaultValue={study?.tool ?? ""} />
        </label>
        <label className="field">
          <span>Who it covers</span>
          <input className="input" name="population" required defaultValue={study?.population ?? ""} placeholder="Product engineering" />
        </label>
        <label className="field">
          <span>Owner</span>
          <input className="input" name="owner" required defaultValue={study?.owner ?? ""} placeholder="VP Engineering" />
        </label>
        <label className="field">
          <span>Rollout date</span>
          <input className="input" name="rolloutDate" type="date" required defaultValue={study?.design.rolloutDate ?? defaultDate} />
        </label>
        <label className="field">
          <span>Function</span>
          <select className="input" name="functionId" defaultValue={study?.functionId ?? "engineering"}>
            <option value="hr">HR</option>
            <option value="engineering">Engineering</option>
            <option value="support">Customer support</option>
            <option value="sales">Sales</option>
            <option value="finance">Finance and ops</option>
            <option value="marketing">Marketing</option>
          </select>
        </label>
        <label className="field">
          <span>Investment</span>
          <select className="input" name="investmentKind" defaultValue={study?.investmentKind ?? "seats"}>
            <option value="seats">Seats</option>
            <option value="agent">Agent</option>
            <option value="training">Training</option>
            <option value="mixed">Mixed</option>
          </select>
        </label>
      </div>
      <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
        <label className="field" style={{ flex: 1 }}>
          <span>What this rollout is trying to learn</span>
          <select className="input" name="question" required={requireQuestion} defaultValue={study?.question ?? ""}>
            <option value="" disabled={requireQuestion}>
              Choose…
            </option>
            {STUDY_QUESTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <InfoButton label="Study questions" lines={STUDY_QUESTIONS.map((item) => `${item.label}: ${item.hint}`)} />
      </div>
      <label className="field">
        <span>What is being rolled out</span>
        <textarea className="input" name="summary" defaultValue={study?.summary ?? ""} placeholder="Who gets it first, who waits, and which number this study will read." />
      </label>
    </>
  )
}

export function RolesPanel({ study, occupations }: { study: Study; occupations: Occupation[] }) {
  const { run, pending, error, warnings } = useRunner()
  const roles = [...study.roles].sort((a, b) => Number(a.reviewed) - Number(b.reviewed) || a.confidence - b.confidence)
  const auto = study.roles.filter((role) => role.autoMapped).length
  if (study.design.locked) {
    return (
      <div className="stack">
        {roles.length === 0 && <p className="text-sm text-muted">No roles yet. Add titles on the group.</p>}
        {roles.map((role) => (
          <p key={role.id}>
            <strong>{role.title}</strong>
            <span className="text-sm text-muted">
              {" "}
              {role.headcount} {role.headcount === 1 ? "person" : "people"}
              {role.onetTitle ? `. ${role.onetTitle}` : ""}
            </span>
          </p>
        ))}
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="row">
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => useSampleOrg(study.id))}>
          Load a sample org
        </button>
        <UploadButton label="Upload CSV" disabled={pending} onFile={(csv) => run(() => uploadOrg(study.id, csv))} />
        <a className="btn btn-ghost" href="/samples/roles">
          Sample file
        </a>
        <button type="button" className="btn btn-ghost" disabled={pending || roles.length === 0} onClick={() => run(() => acceptHighConfidence(study.id))}>
          Accept high-confidence matches
        </button>
        <InfoButton label="Roster file" lines={["File columns: title, team, headcount.", "Names and emails are discarded on import."]} />
      </div>
      <Status error={error} warnings={warnings} />
      {study.roles.length > 0 && <p className="form-note">{`${auto} of ${study.roles.length} titles matched at 75% or better.`}</p>}
      {roles.map((role) => (
        <article key={role.id} className="card stack">
          <div className="row justify-between">
            <div>
              <h3 className="text-lg font-semibold">{role.title}</h3>
              <p className="text-sm text-muted">
                {role.headcount} {role.headcount === 1 ? "person" : "people"}
              </p>
              <p className="text-sm text-muted">
                {role.onetTitle ?? "No match yet"}
                {role.onetCode && <span className="num ml-2">{role.onetCode}</span>}
              </p>
            </div>
            <div className="row">
              {role.headcount < study.privacyFloor && <span className="pill pill-warn">Hidden under {study.privacyFloor}</span>}
              {role.mapSource === "ontology" && <span className="pill">Ontology</span>}
              {role.mapSource === "onet" && <span className="pill">O*NET</span>}
              {role.reviewed && <span className="pill pill-good">Reviewed</span>}
              {role.overridden && <span className="pill">Edited</span>}
              {!role.autoMapped && !role.reviewed && <span className="pill pill-warn">Needs a look</span>}
              {role.autoMapped && <span className="pill pill-strong">{formatPct(role.confidence)} match</span>}
              {!role.autoMapped && role.confidence > 0 && <span className="pill">{formatPct(role.confidence)} match</span>}
            </div>
          </div>
          <div className="row">
            <label className="field" style={{ minWidth: "16rem", flex: 1 }}>
              <span>Closest occupation</span>
              <select
                className="input"
                value={role.onetCode ?? ""}
                onChange={(event) => {
                  const code = event.target.value
                  if (!code) return
                  run(() => setRoleMapping(study.id, role.id, code))
                }}
              >
                <option value="">Choose…</option>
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
          {role.tasks.length > 0 && (
            <div className="row">
              {role.tasks.slice(0, 4).map((task) => (
                <span key={task.name} className={`pill exposure-${task.exposure}`} title={task.name}>
                  {task.name.length > 72 ? `${task.name.slice(0, 69)}…` : task.name}
                </span>
              ))}
              {role.tasks.length > 4 && <span className="pill">{role.tasks.length - 4} more</span>}
            </div>
          )}
        </article>
      ))}
    </div>
  )
}

export function OutcomesPanel({ study, templates }: { study: Study; templates: Template[] }) {
  const { run, pending, error, warnings } = useRunner()
  const [customState, customAction, customPending] = useActionState(addCustomMetric, empty)
  const selected = new Set(study.metrics.map((metric) => metric.id))
  const locked = study.metricsLocked
  return (
    <div className="stack">
      {study.metrics.map((metric) => (
        <article key={metric.id} className="card">
          <div className="row justify-between">
            <div>
              <h3 className="font-semibold">
                {metric.name} {study.primaryMetricId === metric.id && <span className="pill pill-strong">Primary</span>}
                {metric.addedAfterGoLive && <span className="pill">Added after go-live</span>}
              </h3>
              <p className="text-sm text-muted">{metric.description}</p>
              <p className="text-sm text-muted">{metric.sourceHint}</p>
              <div className="row mt-2">
                <span className="pill">{metric.direction === "lower_better" ? "Lower is better" : "Higher is better"}</span>
                <span className="pill">{metric.unit}</span>
              </div>
            </div>
            {(!locked || metric.addedAfterGoLive) && (
              <div className="row">
                {!locked && study.primaryMetricId !== metric.id && (
                  <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => setPrimary(study.id, metric.id))}>
                    Make primary
                  </button>
                )}
                <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => toggleMetric(study.id, metric.id))}>
                  Remove
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
      <div className="card stack">
            <h3 className="font-semibold">{locked ? "Add an outcome" : "Add a template metric"}</h3>
            {locked && <p className="text-sm text-muted">Added after go-live. Not used for the decision.</p>}
            {templates.map((template) => {
              const available = template.metrics.filter((metric) => !selected.has(metric.id))
              if (available.length === 0) return null
              return (
                <div key={template.id}>
                  <p className="kicker mb-2">{template.name}</p>
                  <div className="row">
                    {available.map((metric) => (
                      <button key={metric.id} type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => toggleMetric(study.id, metric.id))}>
                        {metric.name}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <form action={customAction} className="card stack">
            <h3 className="font-semibold">Custom metric</h3>
            <input type="hidden" name="id" value={study.id} />
            <div className="grid-2">
              <label className="field">
                <span>Name</span>
                <input className="input" name="name" />
              </label>
              <label className="field">
                <span>Unit</span>
                <input className="input" name="unit" placeholder="hours" />
              </label>
              <label className="field">
                <span>Direction</span>
                <select className="input" name="direction" defaultValue="lower_better">
                  <option value="lower_better">Lower is better</option>
                  <option value="higher_better">Higher is better</option>
                </select>
              </label>
              <label className="field">
                <span>Description</span>
                <input className="input" name="description" />
              </label>
            </div>
            {customState && !customState.ok && <p className="form-error">{customState.error}</p>}
            <button className="btn btn-ghost" disabled={customPending} type="submit">
              Add metric
            </button>
          </form>
          {!locked && <p className="form-note">The decision reads the primary metric on this list.</p>}
      <Status error={error} warnings={warnings} />
    </div>
  )
}

export function BaselinePanel({ study, connections }: { study: Study; connections: Record<string, Connection> }) {
  const { run, pending, error, warnings } = useRunner()
  const [planState, planAction, planPending] = useActionState(setBaselinePlan, empty)
  const weeks = weekCounts(study)
  const mode = baselineMode(study)
  const planned = plannedBaselineWeeks(study)
  const countdown = baselineCountdown(study)
  const shortFlag = shortBaselineFlag(study)
  return (
    <div className="stack">
      {study.design.locked ? (
        <div className="card stack">
          <h3 className="font-semibold">Baseline</h3>
          <FactList
            rows={[
              { label: "Plan", value: mode === "forward" ? "Capture weeks forward before go-live" : "Past weeks already recorded" },
              { label: "Baseline weeks", value: String(planned) },
              { label: "Measurement weeks", value: String(weeks.post) },
            ]}
          />
        </div>
      ) : (
      <form action={planAction} className="card stack">
        <div className="row justify-between">
          <h3 className="font-semibold">Baseline</h3>
          <InfoButton
            label="Baseline rules"
            lines={[
              `Default: ${DEFAULT_BASELINE_WEEKS} weeks.`,
              `Minimum: ${MIN_BASELINE_WEEKS}, because the estimate needs ${MIN_BASELINE_WEEKS} weeks.`,
              `Under ${DEFAULT_BASELINE_WEEKS} is allowed and flagged on the checklist and in the power check.`,
              "Forward capture: go-live waits until the planned weeks are recorded.",
            ]}
          />
        </div>
        <input type="hidden" name="id" value={study.id} />
        <label className="field">
          <span>Are past weeks already recorded?</span>
          <select className="input" name="baselineMode" defaultValue={mode} disabled={study.design.locked}>
            <option value="past">Yes, upload or connect history</option>
            <option value="forward">No, capture weeks forward before go-live</option>
          </select>
        </label>
        <label className="field">
          <span>Baseline weeks to capture</span>
          <input
            className="input"
            name="plannedBaselineWeeks"
            type="number"
            min={2}
            max={26}
            defaultValue={planned}
            disabled={study.design.locked}
          />
        </label>
        {countdown && mode === "forward" && <p className="text-sm">{countdown}</p>}
        {mode === "past" && (
          <p className="text-sm text-muted">
            {weeks.pre > 0 ? `${weeks.pre} weeks before ${shortDate(study.design.rolloutDate)} are recorded` : "No baseline weeks yet. Add them before go-live."}
          </p>
        )}
        {shortFlag && <p className="text-sm">{shortFlag}</p>}
        {planState && !planState.ok && <p className="form-error">{planState.error}</p>}
        {!study.design.locked && (
          <button className="btn btn-ghost" disabled={planPending} type="submit">
            Save baseline plan
          </button>
        )}
      </form>
      )}
      <div className="card stack">
        <div className="row justify-between">
          <h3 className="font-semibold">{mode === "forward" ? "Capture weeks before go-live" : "Weeks before the rollout"}</h3>
          <InfoButton
            label="Outcome file"
            lines={["File columns: period, team, metric, value, n.", "Uploading a week replaces that week."]}
          />
        </div>
        <div className="row">
          <UploadButton label="Upload CSV" disabled={pending} onFile={(csv) => run(() => uploadOutcomes(study.id, csv))} />
          <a className="btn btn-ghost" href="/samples/outcomes-baseline">
            Example file
          </a>
        </div>
        <FieldConnectors sources={sourcesFor("outcomes")} connections={connections} />
        <details>
          <summary className="cursor-pointer text-sm text-muted">Use sample numbers instead</summary>
          <div className="row mt-3">
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => generateBaseline(study.id))}>
              Fill eight sample weeks
            </button>
          </div>
        </details>
      </div>
      <div className="card stack">
        <div className="row justify-between">
          <h3 className="font-semibold">Experience check-in</h3>
          <InfoButton
            label="Check-in items"
            lines={[
              "Six fixed items: quality, effectiveness, cognitive load, autonomy, usefulness, and confidence.",
              "Experience explains the decision. Outcomes decide it.",
            ]}
          />
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => launchPulse(study.id, "email"))}>
            Record an email wave
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => launchPulse(study.id, "slack"))}>
            Record a Slack wave
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => skipPulse(study.id))}>
            Skip it
          </button>
        </div>
        {study.pulses.map((wave) => (
          <p key={wave.id} className="text-sm">
            {wave.kind === "baseline" ? "Baseline" : "Follow-up"} via {wave.channel}: {wave.responses} of {wave.invited} responses
            {wave.note ? `. ${wave.note}` : ""}
          </p>
        ))}
        {study.pulseSkipped && <p className="text-sm">Check-in skipped</p>}
      </div>
      <div className="card stack">
        <h3 className="font-semibold">Employee notice</h3>
        <p className="text-sm text-muted">Send before the first check-in.</p>
        <div className="row">
          <a className="btn btn-ghost" href={`/notice/${study.id}`}>
            Open the notice
          </a>
          {!study.noticePlanned && (
            <button type="button" className="btn" disabled={pending} onClick={() => run(() => markNotice(study.id))}>
              Notice is planned
            </button>
          )}
          {study.noticePlanned && <span className="pill pill-good">Notice planned</span>}
        </div>
      </div>
      <Status error={error} warnings={warnings} />
    </div>
  )
}

export function DesignPanel({
  study,
  balance,
  postAlreadyIn,
}: {
  study: Study
  balance: string | null
  postAlreadyIn: boolean
}) {
  const { run, pending, error, warnings } = useRunner()
  const [state, action, formPending] = useActionState(updateDesign, empty)
  const locked = study.design.locked
  return (
    <div className="stack">
      {locked ? (
        <FactList
          rows={[
            { label: "How it rolls out", value: ROLLOUT_LABEL[study.design.type] },
            { label: "Go-live date", value: shortDate(study.design.rolloutDate) },
            { label: "Planned measurement weeks", value: String(study.design.plannedPostWeeks) },
            { label: "Use target", value: `${Math.round(study.useThreshold.share * 100)}%` },
            {
              label: "Groups",
              value: study.teams.map((team) => `${team.name} (${ARM_LABEL[team.arm]}, ${team.headcount})`).join(", ") || "No groups yet. Add a team on the canvas.",
            },
          ]}
        />
      ) : (
        <form action={action} className="card stack">
          <input type="hidden" name="id" value={study.id} />
          <label className="field">
            <span>How it rolls out</span>
            <select className="input" name="type" defaultValue={study.design.type}>
              <option value="comparison">Hold a group back</option>
              <option value="staggered">Give it to them later</option>
              <option value="before_after">Everyone at once</option>
            </select>
          </label>
          <div className="grid-2">
            <label className="field">
              <span>Improvement that would make this worth it, %</span>
              <input className="input" name="practicalEffectPct" type="number" min={1} max={80} step={1} defaultValue={Math.round(study.design.practicalEffectPct * 100)} />
            </label>
            <label className="field">
              <span>Planned measurement weeks</span>
              <input className="input" name="plannedPostWeeks" type="number" min={4} max={52} defaultValue={study.design.plannedPostWeeks} />
            </label>
            <label className="field">
              <span>Later wave starts</span>
              <input className="input" name="secondWaveDate" type="date" defaultValue={study.design.secondWaveDate ?? ""} />
            </label>
          </div>
          <label className="row text-sm">
            <input type="checkbox" name="expandIntoControl" defaultChecked={study.design.expandIntoControl} />
            The group that waits can get it later.
          </label>
          <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
            <label className="field" style={{ flex: 1 }}>
              <span>Use target, %</span>
              <input className="input" name="useShare" type="number" min={1} max={100} step={1} defaultValue={Math.round(study.useThreshold.share * 100)} />
            </label>
            <InfoButton
              label="Use target"
              lines={[
                "HarrierStone default is 50%: at least half of the people who got the tool use it in a typical week.",
                "For an agent: the agent handles at least half of the eligible work items.",
                "A judgment call, not a research standard.",
                "Locking the groups locks this bar.",
                "More than 20 points from 50% needs a one-line reason.",
              ]}
            />
          </div>
          <label className="field">
            <span>Reason if more than 20 points from 50%</span>
            <input
              className="input"
              name="thresholdReason"
              defaultValue={study.graph.nodes.find((node) => node.kind === "use")?.thresholdReason ?? ""}
              placeholder="Why this bar fits this rollout"
            />
          </label>
          <label className="row text-sm">
            <input type="checkbox" name="useConfirmed" defaultChecked={study.useThreshold.confirmed} />
            I confirm this use target.
          </label>
          {!study.useThreshold.confirmed && <p className="text-sm">Not confirmed yet. Confirm the use target before go-live.</p>}
          {state && !state.ok && <p className="form-error">{state.error}</p>}
          <button className="btn btn-ghost" disabled={formPending} type="submit">
            Save
          </button>
        </form>
      )}
      {!locked && (
      <div className="card stack">
        <div className="row">
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => applyProposal(study.id))}>
            Suggest a split
          </button>
        </div>
        {balance && <p className="text-sm">{balance}</p>}
        {postAlreadyIn && (
          <div className="callout callout-warn">
            <p>Measurement weeks are in, so locking now marks this retrospective.</p>
          </div>
        )}
        {study.teams.map((team) => (
          <div key={team.id} className="row justify-between border-t border-line py-2">
            <div>
              <p className="font-semibold">{team.name}</p>
              <p className="text-sm text-muted">{team.headcount} people</p>
            </div>
            <div className="row">
              {(["treatment", "control", "unassigned"] as const).map((arm) => (
                <ArmButton key={arm} studyId={study.id} teamId={team.id} arm={arm} current={team.arm} disabled={pending} run={run} />
              ))}
            </div>
          </div>
        ))}
      </div>
      )}
      <ConditionsPanel study={study} />
      <Status error={error} warnings={warnings} />
    </div>
  )
}

function ArmButton({
  studyId,
  teamId,
  arm,
  current,
  disabled,
  run,
}: {
  studyId: string
  teamId: string
  arm: Arm | "unassigned"
  current: string
  disabled: boolean
  run: (work: () => Promise<ActionResult | void>) => void
}) {
  const label = arm === "treatment" ? "Gets it first" : arm === "control" ? "Waits" : "Leave out"
  const on = current === arm
  return (
    <button type="button" className={on ? "btn" : "btn btn-ghost"} disabled={disabled} aria-pressed={on} onClick={() => run(() => setArm(studyId, teamId, arm))}>
      {label}
    </button>
  )
}

export function MeasurePanel({ study, connections }: { study: Study; connections: Record<string, Connection> }) {
  const { run, pending, error, warnings } = useRunner()
  const [state, action, formPending] = useActionState(setAssumptions, empty)
  return (
    <div className="stack">
      <div className="card stack">
        <h3 className="font-semibold">Since the rollout</h3>
        <details>
          <summary className="cursor-pointer text-sm text-muted">Use sample numbers instead</summary>
          <div className="row mt-3">
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => generateMeasurement(study.id))}>
              Fill a sample window
            </button>
          </div>
          {!study.design.locked && <p className="form-note mt-2">Needs confirmed groups</p>}
        </details>
      </div>
      <div className="grid-2">
        <div className="card stack" id="upload-usage">
          <div className="row justify-between">
            <h3 className="font-semibold">Usage</h3>
            <InfoButton
              label="Usage file"
              lines={[
                "File columns: period, team, active_users, sessions_per_user, breadth, seat_cost, token_cost.",
                "The admin account is the direct path.",
                "Uploading a week replaces that week.",
              ]}
            />
          </div>
          <p className="text-sm text-muted">Seat use by team and week.</p>
          <div className="row">
            <UploadButton label="Upload admin export" disabled={pending} onFile={(csv) => run(() => uploadUsage(study.id, csv))} />
            <a className="btn btn-ghost" href="/samples/usage">Example file</a>
          </div>
          <FieldConnectors sources={sourcesFor("usage")} connections={connections} />
        </div>
        <div className="card stack" id="upload-outcomes">
          <div className="row justify-between">
            <h3 className="font-semibold">Outcomes</h3>
            <InfoButton
              label="Outcome file"
              lines={["File columns: period, team, metric, value, n.", "Uploading a week replaces that week."]}
            />
          </div>
          <p className="text-sm text-muted">From the system that already holds the metric.</p>
          <div className="row">
            <UploadButton label="Upload outcomes" disabled={pending} onFile={(csv) => run(() => uploadOutcomes(study.id, csv))} />
            <a className="btn btn-ghost" href="/samples/outcomes-followup">Example file</a>
            <a className="btn btn-ghost" href="/samples/dx">Engineering export</a>
          </div>
          <FieldConnectors sources={sourcesFor("outcomes")} connections={connections} />
        </div>
        <div className="card stack" id="upload-spend">
          <div className="row justify-between">
            <h3 className="font-semibold">Spend</h3>
            <InfoButton
              label="Spend file"
              lines={["File columns: period, amount. Optional: team, category (seat, token, other)."]}
            />
          </div>
          <p className="text-sm text-muted">Invoices for seats and tokens.</p>
          <UploadButton label="Upload spend" disabled={pending} onFile={(csv) => run(() => uploadSpend(study.id, csv))} />
          <FieldConnectors sources={sourcesFor("spend")} connections={connections} />
        </div>
        <div className="card stack">
          <div className="row justify-between">
            <h3 className="font-semibold">Agents</h3>
            <InfoButton label="Agent file" lines={["File columns: period, agent, team, spend, units, metric."]} />
          </div>
          <p className="text-sm text-muted">Measured on the same outcomes as a team.</p>
          <div className="row">
            <UploadButton label="Upload agent work" disabled={pending} onFile={(csv) => run(() => uploadAgents(study.id, csv))} />
            <a className="btn btn-ghost" href="/samples/agents">Sample</a>
          </div>
        </div>
      </div>
      <form action={action} className="card stack">
        <h3 className="font-semibold">Cost assumptions</h3>
        <input type="hidden" name="id" value={study.id} />
        <div className="grid-2">
          <label className="field">
            <span>Loaded pay, $ per person per week</span>
            <input className="input" name="weeklyLoadedCost" type="number" min={1} step="1" defaultValue={study.weeklyLoadedCost} />
          </label>
          <label className="field">
            <span>Other spend in this window, $</span>
            <input className="input" name="otherSpend" type="number" min={0} step="1" defaultValue={study.otherSpend} />
          </label>
        </div>
        {state && !state.ok && <p className="form-error">{state.error}</p>}
        <button className="btn btn-ghost" disabled={formPending} type="submit">
          Save assumptions
        </button>
      </form>
      <Status error={error} warnings={warnings} />
    </div>
  )
}

export function ConditionsPanel({ study }: { study: Study }) {
  const { run, pending, error, warnings } = useRunner()
  const nodes = study.graph?.nodes.filter((node) => node.kind === "condition") ?? []
  return (
    <div className="card stack">
      <div className="row justify-between">
        <h3 className="font-semibold">Conditions</h3>
        <InfoButton
          label="Conditions"
          lines={["Set by the study owner, not asked of employees.", "Conditions explain a use gap. Outcomes decide the study."]}
        />
      </div>
      <p className="form-note">What makes use possible.</p>
      {CONDITION_ITEMS.map((item) => {
        const node = nodes.find((entry) => entry.conditionId === item.id)
        const met = node?.met
        return (
          <div key={item.id} className="row justify-between border-t border-line py-2">
            <p className="font-semibold">{item.title}</p>
            <div className="row">
              {(["yes", "no", "unset"] as const).map((value) => {
                const active = value === "yes" ? met === true : value === "no" ? met === false : met == null
                const label = value === "yes" ? "In place" : value === "no" ? "Missing" : "No answer yet. Choose yes or no."
                return (
                  <button
                    key={value}
                    type="button"
                    className={active ? "btn" : "btn btn-ghost"}
                    disabled={pending}
                    onClick={() => run(() => setCondition(study.id, item.id, value))}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
      <Status error={error} warnings={warnings} />
    </div>
  )
}

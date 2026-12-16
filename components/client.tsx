"use client"

import { useRouter } from "next/navigation"
import { useActionState, useState } from "react"
import { createStudy, resetDemoStudies, viewSampleData } from "@/app/actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { TemplatePicker } from "@/components/template-picker"
import { useRunner } from "@/components/use-runner"
import { chainTemplate } from "@/lib/chain-templates"
import type { ActionResult } from "@/lib/result"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { CustomTemplate } from "@/lib/workspace"

const empty: ActionResult | null = null

export function PrintButton() {
  return (
    <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
      Save as PDF
    </button>
  )
}

export function SampleDataControls({ viewing }: { viewing: boolean }) {
  const router = useRouter()
  const { run, pending, error } = useRunner()
  const [resetting, setResetting] = useState(false)
  return (
    <div className="stack">
      <p className="text-sm text-muted">
        {viewing
          ? "You are viewing the sample company. It is read-only."
          : "The sample company shows finished and live studies. It is read-only and separate from your company."}
      </p>
      <div className="row">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await viewSampleData(!viewing)
              if (result.ok) router.push("/rollouts")
              return result
            })
          }
        >
          {viewing ? "View your company" : "View sample data"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending}
          onClick={() => setResetting(true)}
        >
          Reset sample data
        </button>
      </div>
      {resetting && (
        <ConfirmDialog
          title="Reset sample data?"
          confirmLabel="Reset sample data"
          pending={pending}
          error={error}
          onCancel={() => setResetting(false)}
          onConfirm={() =>
            run(async () => {
              const result = await resetDemoStudies()
              if (result.ok) setResetting(false)
              return result
            })
          }
        >
          <p>The sample company is rebuilt from scratch with fresh dates. Everyone viewing sample data sees the new copy.</p>
          <p className="text-muted">Your own company is not touched.</p>
        </ConfirmDialog>
      )}
      {error && <p className="form-error">{error}</p>}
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

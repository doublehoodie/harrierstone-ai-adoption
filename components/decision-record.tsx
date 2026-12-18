"use client"

import { useState } from "react"
import { recordOwnerDecision } from "@/app/actions"
import { Status, useRunner } from "@/components/use-runner"
import { useCan } from "@/components/viewer"
import { OWNER_CHOICE_LABEL, type Report } from "@/lib/analysis"
import { shortDate } from "@/lib/dates"
import { MIN_REASON, OWNER_CHOICES, evidenceLine } from "@/lib/decision"
import type { OwnerDecision, Study } from "@/lib/types"

/** The recorded decision and the form to add or change it. The same on the report and on the canvas block. */
export function DecisionRecord({ study, report, large = false }: { study: Study; report: Report; large?: boolean }) {
  const { run, pending, error, warnings } = useRunner()
  const allowed = useCan("study.decide")
  const [changing, setChanging] = useState(false)
  const [choice, setChoice] = useState("")
  const [reason, setReason] = useState("")
  const decision = report.ownerDecision
  const earlier = [...(study.earlierDecisions ?? [])].reverse()
  const canDecide = allowed && study.design.locked
  const open = canDecide && (!decision || changing)

  function close() {
    setChanging(false)
    setChoice("")
    setReason("")
  }

  const title = decision ? report.decisionLabel : "No decision yet"
  return (
    <div className="decision-record">
      {large ? <h2 className={decision ? undefined : "text-muted"}>{title}</h2> : <p className={decision ? "font-semibold" : "text-sm text-muted"}>{title}</p>}
      {decision && <DecisionFacts decision={decision} />}
      {decision && canDecide && !changing && (
        <button type="button" className="btn btn-ghost no-print" onClick={() => setChanging(true)}>
          Change decision
        </button>
      )}
      {open && (
        <div className="stack no-print">
          {!report.final && <p className="text-sm">The planned weeks are not all in, so the reading can still change. The decision will be marked as made early.</p>}
          <label className="field">
            <span>{decision ? "New decision" : "Decision"}</span>
            <select className="input" value={choice} disabled={pending} onChange={(event) => setChoice(event.target.value)}>
              <option value="">Choose one</option>
              {OWNER_CHOICES.map((item) => (
                <option key={item} value={item}>
                  {OWNER_CHOICE_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{decision ? "Reason for the change" : "Reason"}</span>
            <input className="input" value={reason} placeholder="One sentence" disabled={pending} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={pending || !choice || reason.trim().length < MIN_REASON}
              onClick={() =>
                run(async () => {
                  const result = await recordOwnerDecision(study.id, choice, reason)
                  if (result.ok) close()
                  return result
                })
              }
            >
              Record decision
            </button>
            {decision && (
              <button type="button" className="btn btn-ghost" disabled={pending} onClick={close}>
                Cancel
              </button>
            )}
          </div>
          <Status error={error} warnings={warnings} />
        </div>
      )}
      {earlier.length > 0 && (
        <details className="limit-note">
          <summary>{earlier.length === 1 ? "Show the earlier decision" : `Show ${earlier.length} earlier decisions`}</summary>
          {earlier.map((item, index) => (
            <div key={`${item.at}-${index}`}>
              <p className="font-semibold">{OWNER_CHOICE_LABEL[item.choice]}</p>
              <DecisionFacts decision={item} />
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

function DecisionFacts({ decision }: { decision: OwnerDecision }) {
  return (
    <>
      <p className="text-sm text-muted">
        {decision.by} on {shortDate(decision.at)}
      </p>
      <p className="text-sm">{decision.reason}</p>
      {decision.evidence && <p className="text-sm text-muted">{evidenceLine(decision.evidence)}</p>}
    </>
  )
}

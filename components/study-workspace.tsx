"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react"
import { endStudyNow, lockAndGoLive, saveChainTemplate, startFollowUp } from "@/app/actions"
import { ChecklistPanel } from "@/components/checklist-panel"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { LimitNote } from "@/components/limit-note"
import { teamLimit } from "@/lib/limits"
import { StudySettings } from "@/components/study-settings"
import { Icon } from "@/components/icon"
import { Status, useRunner } from "@/components/use-runner"
import { requiredChecklistGaps } from "@/lib/checklist"
import { longDate } from "@/lib/dates"
import type { Report } from "@/lib/analysis"
import type { Occupation } from "@/lib/ontology"
import {
  canonicalMode,
  defaultMode,
  modeLabel,
  statusDetail,
  statusLabel,
  statusTone,
  studyStatus,
  type CanvasMode,
} from "@/lib/status"
import type { Study, Template } from "@/lib/types"
import type { Connection as SourceConnection } from "@/lib/workspace"

export type WorkspacePanel = "checklist" | "detail" | "settings" | null

export function StudyWorkspace({
  study,
  report,
  children,
  onSelectNode,
  detail,
  detailOpen = false,
  detailTick = 0,
}: {
  study: Study
  report: Report
  children: ReactNode
  onSelectNode?: (nodeId: string | undefined, face: string) => void
  detail?: ReactNode
  detailOpen?: boolean
  /** Changes on every node click, so the panel reopens even after it was closed. */
  detailTick?: number
}) {
  return (
    <Suspense fallback={<div className="studio-loading">Loading the study…</div>}>
      <WorkspaceInner study={study} report={report} onSelectNode={onSelectNode} detail={detail} detailOpen={detailOpen} detailTick={detailTick}>
        {children}
      </WorkspaceInner>
    </Suspense>
  )
}

function WorkspaceInner({
  study,
  report: _report,
  children,
  onSelectNode,
  detail,
  detailOpen,
  detailTick,
}: {
  study: Study
  report: Report
  children: ReactNode
  onSelectNode?: (nodeId: string | undefined, face: string) => void
  detail?: ReactNode
  detailOpen: boolean
  detailTick: number
}) {
  const router = useRouter()
  const search = useSearchParams()
  const status = studyStatus(study)
  const detailLine = statusDetail(study)
  const tone = statusTone(status)
  const requiredGaps = requiredChecklistGaps(study)
  const { run, pending, error, warnings } = useRunner()

  const modeParam = search.get("mode")
  const panelParam = search.get("panel")
  const initialMode = canonicalMode(modeParam) ?? defaultMode(study)
  const [mode, setMode] = useState<CanvasMode>(initialMode)
  const [panel, setPanel] = useState<WorkspacePanel>(() => {
    if (panelParam === "checklist" || panelParam === "detail" || panelParam === "settings") return panelParam
    return null
  })
  const [lockDialog, setLockDialog] = useState<"confirm" | "gaps" | null>(null)
  const [ending, setEnding] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateName, setTemplateName] = useState("")
  const canSaveTemplate = status === "draft" || status === "ready" || status === "ended"

  useEffect(() => {
    const next = canonicalMode(modeParam)
    if (next && next !== mode) setMode(next)
  }, [modeParam, mode])

  useEffect(() => {
    if (detailOpen) setPanel("detail")
  }, [detailOpen, detailTick])

  const pushQuery = useCallback(
    (nextMode: CanvasMode, nextPanel: WorkspacePanel) => {
      const params = new URLSearchParams()
      params.set("mode", nextMode)
      if (nextPanel) params.set("panel", nextPanel)
      const face = search.get("face")
      if (face) params.set("face", face)
      router.replace(`/studies/${study.id}/canvas?${params.toString()}`, { scroll: false })
    },
    [router, search, study.id],
  )

  function chooseMode(next: CanvasMode) {
    setMode(next)
    pushQuery(next, panel)
  }

  function choosePanel(next: WorkspacePanel) {
    const value = panel === next ? null : next
    setPanel(value)
    pushQuery(mode, value)
  }

  const locked = Boolean(study.design.locked)
  const readOnlyDesign = locked && mode === "build"
  const lockDate = study.wentLiveAt || study.design.lockedAt

  return (
    <div className="studio" data-mode={mode} data-status={status}>
      <header className="studio-bar no-print">
        <div className="studio-bar-left">
          <Link href="/rollouts" className="crumb">
            Portfolio
          </Link>
          <span className="crumb-sep" aria-hidden>
            /
          </span>
          <div className="min-w-0">
            <p className="studio-title">{study.name}</p>
            <p className="studio-sub">{study.tool}</p>
          </div>
          <span className="status" title={detailLine ?? undefined}>
            <span className={`status-dot ${tone}`} />
            {statusLabel(status)}
            {detailLine ? <span className="studio-status-detail">{detailLine}</span> : null}
          </span>
        </div>

        <div className="studio-modes" role="tablist" aria-label="Canvas mode">
          {(["build", "run", "report"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              className={mode === item ? "studio-mode on" : "studio-mode"}
              onClick={() => chooseMode(item)}
            >
              {modeLabel(item)}
            </button>
          ))}
        </div>

        <div className="studio-bar-right">
          <button type="button" className="icon-btn" aria-label="Study settings" title="Study settings" aria-pressed={panel === "settings"} onClick={() => choosePanel("settings")}>
            <Icon name="settings" size={16} />
          </button>
          <button type="button" className={panel === "checklist" ? "btn" : "btn btn-ghost"} onClick={() => choosePanel("checklist")}>
            Checklist
          </button>
          {canSaveTemplate && (
            <button type="button" className="btn btn-ghost" onClick={() => setTemplateOpen(true)}>
              Save as template
            </button>
          )}
          {mode === "build" && !locked && (
            <button type="button" className="btn" disabled={pending} onClick={() => setLockDialog(requiredGaps.length > 0 ? "gaps" : "confirm")}>
              Lock and go live
            </button>
          )}
          {mode === "run" && status === "live" && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => setEnding(true)}
            >
              End study now
            </button>
          )}
        </div>
      </header>

      {templateOpen && (
        <div className="confirm-backdrop" role="presentation" onClick={() => setTemplateOpen(false)}>
          <form
            className="confirm-dialog stack"
            role="dialog"
            aria-labelledby="template-save-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              run(async () => {
                const result = await saveChainTemplate(study.id, templateName)
                if (result.ok) setTemplateOpen(false)
                return result
              })
            }}
          >
            <h2 id="template-save-title" className="font-semibold">Save as template</h2>
            <label className="field">
              <span>Template name</span>
              <input className="input" value={templateName} onChange={(event) => setTemplateName(event.target.value)} required />
            </label>
            <div className="row">
              <button type="submit" className="btn" disabled={pending}>Save</button>
              <button type="button" className="btn btn-ghost" onClick={() => setTemplateOpen(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {readOnlyDesign && (
        <div className="studio-banner no-print">
          <p>Locked at go-live on {lockDate ? longDate(lockDate) : "the go-live date"}.</p>
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() => run(async () => {
              const result = await startFollowUp(study.id)
              if (result.ok && result.nodeId) router.push(`/studies/${result.nodeId}/canvas?mode=build`)
              return result
            })}
          >
            Start a follow-up study
          </button>
        </div>
      )}
      {ending && (
        <ConfirmDialog
          title={`End ${study.name} now?`}
          confirmLabel="End study"
          pending={pending}
          error={error}
          onCancel={() => setEnding(false)}
          onConfirm={() =>
            run(async () => {
              const result = await endStudyNow(study.id)
              if (result.ok) {
                setEnding(false)
                router.push(`/studies/${study.id}/canvas?mode=report`)
              }
              return result
            })
          }
        >
          <p>Measurement stops today, before the planned end. The report reads only the weeks measured so far, so the result may be less certain.</p>
          <p className="text-muted">This cannot be undone. To measure again, start a follow-up study.</p>
        </ConfirmDialog>
      )}
      {lockDialog && (
        <div className="confirm-backdrop" role="presentation" onClick={() => setLockDialog(null)}>
          <div
            className="confirm-dialog confirm-dialog-wide stack"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lock-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            {lockDialog === "gaps" ? (
              <>
                <h2 id="lock-dialog-title" className="font-semibold">Still needed before go-live</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {requiredGaps.map((gap) => (
                    <li key={gap}>{gap}</li>
                  ))}
                </ul>
                <div className="row">
                  <button type="button" className="btn" onClick={() => setLockDialog(null)}>
                    Keep editing
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="lock-dialog-title" className="font-semibold">Lock and go live</h2>
                <LimitNote limit={teamLimit(study, "setup")} />
                <div>
                  <p className="kicker">What locks</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                    <li>Groups and who waits: {study.teams.map((team) => `${team.name} (${team.arm === "treatment" ? "gets it first" : team.arm === "control" ? "waits" : "left out"})`).join(", ") || "No groups yet. Add a team on the canvas."}</li>
                    <li>
                      Agreed metrics and the primary metric:{" "}
                      {study.metrics.filter((metric) => !metric.addedAfterGoLive).map((metric) => (metric.id === study.primaryMetricId ? `${metric.name} (primary)` : metric.name)).join(", ") || "none"}
                    </li>
                    <li>
                      Each use target:{" "}
                      {study.graph.nodes.filter((node) => node.kind === "use").map((node) => `${node.title} ${Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)}%`).join(", ") || `${Math.round(study.useThreshold.share * 100)}%`}
                    </li>
                    <li>
                      The baseline window: {study.design.baselineMode === "forward" ? "capture forward" : "past weeks already recorded"}, {study.design.plannedBaselineWeeks} weeks
                    </li>
                    <li>The go-live date: {longDate(study.design.rolloutDate)}</li>
                    <li>The links: {study.graph.edges.length} on the chain</li>
                  </ul>
                </div>
                <div>
                  <p className="kicker">What stays editable</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                    <li>Node names and notes</li>
                    <li>Data sources and uploads</li>
                    <li>Condition answers</li>
                    <li>Value rates</li>
                    <li>Employee check-in sends</li>
                    <li>New outcomes, labeled Added after go-live, not used for the decision</li>
                  </ul>
                </div>
                {error && <p className="form-error">{error}</p>}
                <div className="row">
                  <button
                    type="button"
                    className="btn"
                    disabled={pending}
                    onClick={() => run(async () => {
                      const result = await lockAndGoLive(study.id)
                      if (result.ok) setLockDialog(null)
                      return result
                    })}
                  >
                    Lock and go live
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => setLockDialog(null)}>
                    Keep editing
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="studio-body">
        <div className="studio-canvas-wrap" data-mode={mode}>
          {children}
        </div>

        {panel && (
          <aside className="studio-drawer no-print" aria-label="Study panel">
            <div className="studio-drawer-head">
              {panel !== "detail" && <strong>{panel === "checklist" ? "Checklist" : "Study settings"}</strong>}
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => choosePanel(null)}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="studio-drawer-body">
              {panel === "checklist" && (
                <ChecklistPanel
                  study={study}
                  onSelectItem={(item) => {
                    onSelectNode?.(item.nodeId, item.face)
                    setPanel("detail")
                    pushQuery(mode, "detail")
                  }}
                />
              )}
              {panel === "settings" && <StudySettings study={study} />}
              {panel === "detail" && (detail ?? <p className="text-sm text-muted">Nothing selected</p>)}
            </div>
          </aside>
        )}
      </div>
      <div className="studio-status-line no-print">
        <Status error={error} warnings={warnings} />
      </div>
    </div>
  )
}

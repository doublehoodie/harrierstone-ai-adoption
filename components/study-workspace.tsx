"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react"
import { lockAndGoLive } from "@/app/actions"
import { ChecklistPanel } from "@/components/checklist-panel"
import { Icon } from "@/components/icon"
import { Status, useRunner } from "@/components/use-runner"
import { requiredChecklistGaps } from "@/lib/checklist"
import type { Report } from "@/lib/analysis"
import type { Occupation } from "@/lib/ontology"
import {
  defaultMode,
  isCanvasMode,
  modeLabel,
  statusDetail,
  statusLabel,
  statusTone,
  studyStatus,
  type CanvasMode,
} from "@/lib/status"
import type { Study, Template } from "@/lib/types"
import type { Connection as SourceConnection } from "@/lib/workspace"

export type WorkspacePanel = "checklist" | "detail" | null

export function StudyWorkspace({
  study,
  report,
  children,
  onSelectFace,
  detail,
  detailOpen = false,
}: {
  study: Study
  report: Report
  children: ReactNode
  onSelectFace?: (face: string) => void
  detail?: ReactNode
  detailOpen?: boolean
}) {
  return (
    <Suspense fallback={<div className="studio-loading">Loading the study…</div>}>
      <WorkspaceInner study={study} report={report} onSelectFace={onSelectFace} detail={detail} detailOpen={detailOpen}>
        {children}
      </WorkspaceInner>
    </Suspense>
  )
}

function WorkspaceInner({
  study,
  report: _report,
  children,
  onSelectFace,
  detail,
  detailOpen,
}: {
  study: Study
  report: Report
  children: ReactNode
  onSelectFace?: (face: string) => void
  detail?: ReactNode
  detailOpen: boolean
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
  const initialMode = isCanvasMode(modeParam) ? modeParam : defaultMode(study)
  const [mode, setMode] = useState<CanvasMode>(initialMode)
  const [panel, setPanel] = useState<WorkspacePanel>(() => {
    if (panelParam === "checklist" || panelParam === "detail") return panelParam
    return null
  })

  useEffect(() => {
    if (isCanvasMode(modeParam) && modeParam !== mode) setMode(modeParam)
  }, [modeParam, mode])

  useEffect(() => {
    if (detailOpen) setPanel("detail")
  }, [detailOpen])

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
  const readOnlyDesign = locked && mode === "design"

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
          {(["design", "live", "read"] as const).map((item) => (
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
          <button type="button" className={panel === "checklist" ? "btn" : "btn btn-ghost"} onClick={() => choosePanel("checklist")}>
            Checklist
          </button>
          {mode === "design" && (
            <button
              type="button"
              className="btn"
              disabled={pending || locked || requiredGaps.length > 0}
              onClick={() => run(() => lockAndGoLive(study.id))}
            >
              {locked ? "Locked" : "Lock and go live"}
            </button>
          )}
          {mode === "read" && (
            <>
              <a className="btn btn-ghost" href={`/studies/${study.id}/calculations`}>
                Calculations
              </a>
              <a className="btn btn-ghost" href={`/studies/${study.id}/pdf`} download>
                PDF
              </a>
            </>
          )}
        </div>
      </header>

      {readOnlyDesign && (
        <p className="studio-banner no-print">Design locked</p>
      )}

      <div className="studio-body">
        <div className="studio-canvas-wrap" data-mode={mode}>
          {children}
        </div>

        {panel && (
          <aside className="studio-drawer no-print" aria-label="Study panel">
            <div className="studio-drawer-head">
              <strong>{panel === "checklist" ? "Checklist" : "Details"}</strong>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => choosePanel(null)}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="studio-drawer-body">
              {panel === "checklist" && (
                <ChecklistPanel
                  study={study}
                  onSelectFace={(face) => {
                    onSelectFace?.(face)
                    setPanel("detail")
                    pushQuery(mode, "detail")
                  }}
                />
              )}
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

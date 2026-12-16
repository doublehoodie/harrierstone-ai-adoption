"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { discardUpload, inspectUpload, rollBackUpload, saveUploadedFile, startUpload, type Inspection } from "@/app/data-actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { useCan, useGuest } from "@/components/viewer"
import type { Source } from "@/db/schema"
import { shortDate } from "@/lib/dates"
import { SOURCE_ORDER, SOURCE_SPECS, type Mapping } from "@/lib/ingest"
import { browserSupabase } from "@/lib/supabase/browser"

const BUCKET = "uploads"

type Stage = { kind: "idle" } | { kind: "busy"; note: string } | { kind: "checked"; path: string; fileName: string; inspection: Inspection }

export function DataUpload({ initialSource, readOnly }: { initialSource: Source; readOnly: string | null }) {
  const router = useRouter()
  const [source, setSource] = useState<Source>(initialSource)
  const [stage, setStage] = useState<Stage>({ kind: "idle" })
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const busy = stage.kind === "busy" || pending

  async function choose(file: File) {
    setError(null)
    setSaved(null)
    if (stage.kind === "checked") void discardUpload(stage.path)
    setStage({ kind: "busy", note: `Uploading ${file.name}` })
    const target = await startUpload(source, file.name, file.size)
    if (!target.ok) {
      setStage({ kind: "idle" })
      setError(target.error)
      return
    }
    const sent = await browserSupabase().storage.from(BUCKET).uploadToSignedUrl(target.path, target.token, file, { upsert: false })
    if (sent.error) {
      setStage({ kind: "idle" })
      setError("The file didn't upload. Check your connection and try again.")
      return
    }
    setStage({ kind: "busy", note: `Checking ${file.name}` })
    const inspection = await inspectUpload(source, target.path, null)
    if (!inspection.ok) {
      setStage({ kind: "idle" })
      setError(inspection.error)
      void discardUpload(target.path)
      return
    }
    setStage({ kind: "checked", path: target.path, fileName: file.name, inspection })
  }

  function remap(mapping: Mapping, nextSource = source) {
    if (stage.kind !== "checked") return
    const { path, fileName } = stage
    setError(null)
    startTransition(async () => {
      const inspection = await inspectUpload(nextSource, path, mapping)
      if (!inspection.ok) setError(inspection.error)
      else setStage({ kind: "checked", path, fileName, inspection })
    })
  }

  function changeSource(next: Source) {
    setSource(next)
    setSaved(null)
    if (stage.kind !== "checked") return
    const { path, fileName } = stage
    startTransition(async () => {
      const inspection = await inspectUpload(next, path, null)
      if (!inspection.ok) setError(inspection.error)
      else setStage({ kind: "checked", path, fileName, inspection })
    })
  }

  function save() {
    if (stage.kind !== "checked") return
    const { path, fileName, inspection } = stage
    setError(null)
    startTransition(async () => {
      const result = await saveUploadedFile(inspection.source, path, inspection.mapping, fileName)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setStage({ kind: "idle" })
      setSaved(`Saved ${fileName}. It's at the top of the upload history.`)
      router.refresh()
    })
  }

  function discard() {
    if (stage.kind !== "checked") return
    void discardUpload(stage.path)
    setStage({ kind: "idle" })
    setError(null)
  }

  const spec = SOURCE_SPECS[source]
  return (
    <section className="card stack">
      <div className="stack" style={{ gap: 4 }}>
        <h2 className="font-semibold">Upload a file</h2>
        <p className="text-sm text-muted">CSV or Excel, up to 20 MB. You can check the file before anything is saved.</p>
      </div>
      {readOnly && <p className="text-sm text-muted">{readOnly}</p>}
      <div className="data-upload-row">
        <label className="field">
          <span>What the file holds</span>
          <select className="input" value={source} disabled={busy || Boolean(readOnly)} onChange={(event) => changeSource(event.target.value as Source)}>
            {SOURCE_ORDER.map((item) => (
              <option key={item} value={item}>
                {SOURCE_SPECS[item].label}
              </option>
            ))}
          </select>
        </label>
        <label className="btn" aria-disabled={readOnly || busy ? "true" : undefined}>
          {stage.kind === "checked" ? "Choose another file" : "Choose a file"}
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy || Boolean(readOnly)}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file) void choose(file)
            }}
          />
        </label>
        <p className="text-sm text-muted data-upload-note">
          {spec.summary}{" "}
          <a href={`/data/templates/${source}.csv`}>CSV template</a>, <a href={`/data/templates/${source}.xlsx`}>Excel template</a>
        </p>
      </div>
      {stage.kind === "busy" && <p className="text-sm text-muted" role="status">{stage.note}</p>}
      {error && <p className="text-sm form-error" role="alert">{error}</p>}
      {saved && <p className="text-sm" role="status">{saved}</p>}
      {stage.kind === "checked" && (
        <CheckedFile fileName={stage.fileName} inspection={stage.inspection} pending={pending} onMap={remap} onSave={save} onDiscard={discard} />
      )}
    </section>
  )
}

function CheckedFile({
  fileName,
  inspection,
  pending,
  onMap,
  onSave,
  onDiscard,
}: {
  fileName: string
  inspection: Inspection
  pending: boolean
  onMap: (mapping: Mapping) => void
  onSave: () => void
  onDiscard: () => void
}) {
  const spec = SOURCE_SPECS[inspection.source]
  const { check } = inspection
  const blocked = check.errors.length > 0
  const errorCount = check.errors.length + check.moreErrors
  const roster = inspection.source === "roster"
  const weeks = check.weeks
  const summary = roster
    ? `${check.rowsRead} ${check.rowsRead === 1 ? "row" : "rows"} read. ${inspection.roster.length} ${inspection.roster.length === 1 ? "team" : "teams"} will replace your roster.`
    : `${check.rowsRead} ${check.rowsRead === 1 ? "row" : "rows"} read. ${check.values} values for ${check.teams} ${check.teams === 1 ? "team" : "teams"}${
        weeks.length > 0 ? `, weeks of ${shortDate(weeks[0].week)} to ${shortDate(weeks[weeks.length - 1].week)}` : ""
      }.`

  return (
    <div className="stack">
      <div className="data-section">
        <h3 className="font-semibold">Columns in {fileName}</h3>
        <p className="text-sm text-muted">Each field reads from one column. The choices are saved for the next {spec.label.toLowerCase()} file.</p>
        <div className="admin-form-grid">
          {spec.fields.map((field) => (
            <label key={field.key} className="field" title={field.help}>
              <span>
                {field.label}
                {field.required ? "" : " (optional)"}
              </span>
              <select
                className="input"
                value={inspection.mapping[field.key] ?? ""}
                disabled={pending}
                onChange={(event) => onMap({ ...inspection.mapping, [field.key]: event.target.value || null })}
              >
                <option value="">Not in this file</option>
                {inspection.headers.map((header) => (
                  <option key={header} value={header}>
                    {header}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div className="data-section stack">
        <h3 className="font-semibold">Checks</h3>
        <p className="status">
          <span className={blocked ? "status-dot warn" : "status-dot good"} aria-hidden />
          {blocked ? `${errorCount} ${errorCount === 1 ? "problem" : "problems"} to fix before this file can be saved.` : "No problems found."}
        </p>
        {blocked && (
          <ul className="data-errors text-sm">
            {check.errors.map((item, index) => (
              <li key={index}>
                <span className="text-muted">{item.row === 1 ? "Columns" : `Row ${item.row}`}</span> {item.message}
              </li>
            ))}
            {check.moreErrors > 0 && <li className="text-muted">And {check.moreErrors} more. Fix these first, then upload the file again.</li>}
          </ul>
        )}
        {!blocked && <p className="text-sm">{summary}</p>}
        {[...check.warnings, ...inspection.replaces].map((note) => (
          <p key={note} className="text-sm text-muted">
            {note}
          </p>
        ))}
      </div>

      {roster && inspection.roster.length > 0 ? (
        <div className="data-section">
          <h3 className="font-semibold">Your roster after saving</h3>
          <div className="work-table-wrap">
            <table className="work admin-table">
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Function</th>
                  <th>Headcount</th>
                  <th>Largest title</th>
                </tr>
              </thead>
              <tbody>
                {inspection.roster.map((team) => (
                  <tr key={team.name}>
                    <td>{team.name}</td>
                    <td>{team.functionId ? functionLabel(team.functionId) : ""}</td>
                    <td>{team.headcount}</td>
                    <td>{team.roleTitle ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="data-section">
          <h3 className="font-semibold">First rows of the file</h3>
          <div className="work-table-wrap">
            <table className="work admin-table">
              <thead>
                <tr>
                  <th>Row</th>
                  {inspection.headers.map((header) => (
                    <th key={header}>{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {inspection.sample.map((row, index) => (
                  <tr key={index}>
                    <td className="text-muted">{index + 2}</td>
                    {inspection.headers.map((header, column) => (
                      <td key={header}>{row[column] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="row">
        <button type="button" className="btn" disabled={blocked || pending} onClick={onSave}>
          {roster ? "Save roster" : "Save file"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={onDiscard}>
          Discard file
        </button>
      </div>
    </div>
  )
}

const FUNCTIONS: Record<string, string> = {
  hr: "HR",
  engineering: "Engineering",
  support: "Customer support",
  sales: "Sales",
  finance: "Finance",
  marketing: "Marketing",
  it: "IT",
  legal: "Legal",
  procurement: "Procurement and operations",
}

function functionLabel(id: string): string {
  return FUNCTIONS[id] ?? id
}

/** Roll back: the upload stops counting everywhere, and earlier values for the same weeks come back. */
export function RollBackUpload({ id, fileName, source }: { id: string; fileName: string; source: Source }) {
  const router = useRouter()
  const guest = useGuest()
  const canUpload = useCan("data.upload")
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  if (guest || !canUpload) return null
  const roster = source === "roster"
  return (
    <>
      <button type="button" className="btn-text" onClick={() => setOpen(true)}>
        Roll back
      </button>
      {open && (
        <ConfirmDialog
          title={`Roll back ${fileName}?`}
          confirmLabel="Roll back"
          pending={pending}
          error={error}
          onCancel={() => {
            setOpen(false)
            setError(null)
          }}
          onConfirm={() =>
            startTransition(async () => {
              const result = await rollBackUpload(id)
              if (!result.ok) {
                setError(result.error)
                return
              }
              setOpen(false)
              router.refresh()
            })
          }
        >
          <p>
            {roster
              ? "Your roster goes back to the teams it had before this file."
              : "Its values stop counting in every study and chart. Where an earlier upload covered the same weeks, those values come back."}
          </p>
          <p>The file stays in the history. A roll back can't be undone; upload the file again to bring its values back.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

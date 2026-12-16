"use client"

import { useState } from "react"
import { deleteStudy, saveStudyField } from "@/app/actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { Status, useRunner } from "@/components/use-runner"
import { shortDate } from "@/lib/dates"
import { baselineMode, plannedBaselineWeeks, weekCounts } from "@/lib/progress"
import { questionLabel, STUDY_QUESTIONS } from "@/lib/starters"
import type { Study } from "@/lib/types"

const FUNCTIONS: { id: Study["functionId"]; label: string }[] = [
  { id: "hr", label: "HR" },
  { id: "engineering", label: "Engineering" },
  { id: "support", label: "Customer support" },
  { id: "sales", label: "Sales" },
  { id: "finance", label: "Finance" },
  { id: "marketing", label: "Marketing" },
  { id: "it", label: "IT" },
  { id: "legal", label: "Legal" },
  { id: "procurement", label: "Procurement and operations" },
]

export function StudySettings({ study }: { study: Study }) {
  const { run, pending, error } = useRunner()
  const [saved, setSaved] = useState<string | null>(null)
  const locked = study.design.locked
  const weeks = weekCounts(study)
  const mode = baselineMode(study)
  const planned = plannedBaselineWeeks(study)

  function save(field: string, value: string) {
    run(async () => {
      const result = await saveStudyField(study.id, field, value)
      if (result.ok) setSaved(field)
      return result
    })
  }

  if (locked) {
    return (
      <div className="stack">
        <h2 className="font-semibold">Study settings</h2>
        <dl className="stack" style={{ gap: "0.65rem" }}>
          {[
            ["Study name", study.name],
            ["Who it covers", study.population],
            ["Function", FUNCTIONS.find((item) => item.id === study.functionId)?.label ?? study.functionId],
            ["Question", questionLabel(study.question)],
            ["Privacy floor", String(study.privacyFloor)],
            ["What is being rolled out", study.summary || "No description yet. Add it in study settings."],
            ["Loaded pay per person per week", String(study.weeklyLoadedCost)],
            ["Other spend", String(study.otherSpend)],
            ["Baseline", mode === "forward" ? "Capture weeks forward" : "Past weeks already recorded"],
            ["Baseline weeks", String(planned)],
            ["Employee check-in", study.showExperience === false ? "Off" : "On"],
            ["Conditions", study.showConditions === false ? "Off" : "On"],
            ["Measurement weeks", String(weeks.post)],
            ["Go-live", shortDate(study.design.rolloutDate)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="kicker">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {!study.demo && <DeleteStudy study={study} />}
      </div>
    )
  }

  return (
    <div className="stack">
      <h2 className="font-semibold">Study settings</h2>
      <BlurField label="Study name" value={study.name} saved={saved === "name"} disabled={pending} onSave={(value) => save("name", value)} />
      <BlurField label="Who it covers" value={study.population} saved={saved === "population"} disabled={pending} onSave={(value) => save("population", value)} />
      <label className="field">
        <span>Function</span>
        <select className="input" value={study.functionId} disabled={pending} onChange={(event) => save("functionId", event.target.value)}>
          {FUNCTIONS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        {saved === "functionId" && <span className="form-note">Saved</span>}
      </label>
      <label className="field">
        <span>What this rollout is trying to learn</span>
        <select className="input" value={study.question ?? ""} disabled={pending} onChange={(event) => save("question", event.target.value)}>
          <option value="" disabled>
            Choose…
          </option>
          {STUDY_QUESTIONS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        {saved === "question" && <span className="form-note">Saved</span>}
      </label>
      <label className="check-line">
        <input
          type="checkbox"
          checked={study.showExperience !== false}
          disabled={pending}
          onChange={(event) => save("showExperience", event.target.checked ? "on" : "off")}
        />
        Employee check-in
        {saved === "showExperience" && <span className="form-note">Saved</span>}
      </label>
      <label className="check-line">
        <input
          type="checkbox"
          checked={study.showConditions !== false}
          disabled={pending}
          onChange={(event) => save("showConditions", event.target.checked ? "on" : "off")}
        />
        Conditions
        {saved === "showConditions" && <span className="form-note">Saved</span>}
      </label>
      <BlurField label="Privacy floor (min 5)" value={String(study.privacyFloor)} type="number" saved={saved === "privacyFloor"} disabled={pending} onSave={(value) => save("privacyFloor", value)} />
      <label className="field">
        <span>What is being rolled out</span>
        <textarea className="input" defaultValue={study.summary} disabled={pending} onBlur={(event) => {
          if (event.target.value.trim() !== study.summary) save("summary", event.target.value)
        }} />
        {saved === "summary" && <span className="form-note">Saved</span>}
      </label>
      <BlurField label="Loaded pay per person per week" value={String(study.weeklyLoadedCost)} type="number" saved={saved === "weeklyLoadedCost"} disabled={pending} onSave={(value) => save("weeklyLoadedCost", value)} />
      <BlurField label="Other spend" value={String(study.otherSpend)} type="number" saved={saved === "otherSpend"} disabled={pending} onSave={(value) => save("otherSpend", value)} />
      <label className="field">
        <span>Baseline</span>
        <select className="input" value={mode} disabled={pending} onChange={(event) => save("baselineMode", event.target.value)}>
          <option value="past">Past weeks already recorded</option>
          <option value="forward">Capture weeks forward before go-live</option>
        </select>
        {saved === "baselineMode" && <span className="form-note">Saved</span>}
      </label>
      <BlurField label="Baseline weeks" value={String(planned)} type="number" saved={saved === "plannedBaselineWeeks"} disabled={pending} onSave={(value) => save("plannedBaselineWeeks", value)} />
      <p className="text-sm text-muted">{weeks.pre} weeks recorded before {shortDate(study.design.rolloutDate)}.</p>
      <Status error={error} warnings={[]} />
      {!study.demo && <DeleteStudy study={study} />}
    </div>
  )
}

function DeleteStudy({ study }: { study: Study }) {
  const [open, setOpen] = useState(false)
  const { run, pending, error } = useRunner()
  const live = study.design.locked
  return (
    <div className="stack" style={{ marginTop: 24 }}>
      <h3 className="font-semibold">Delete study</h3>
      <p className="form-note">Removes the study, its canvas and its results from your company.</p>
      <div className="row">
        <button type="button" className="btn btn-ghost btn-ghost-danger" onClick={() => setOpen(true)}>
          Delete study
        </button>
      </div>
      {open && (
        <ConfirmDialog
          title={`Delete ${study.name}?`}
          confirmLabel="Delete study"
          phrase={study.name}
          pending={pending}
          error={error}
          onCancel={() => setOpen(false)}
          onConfirm={(typed) => run(() => deleteStudy(study.id, typed))}
        >
          <p>
            {live
              ? "This study is live. Deleting it stops measurement and removes its canvas, its weekly data and its report for everyone in your company."
              : "This removes the study's canvas and everything entered so far for everyone in your company."}{" "}
            The tool stays in your portfolio.
          </p>
          <p className="text-muted">This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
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
      {saved && <span className="form-note">Saved</span>}
    </label>
  )
}

"use client"

import { useActionState } from "react"
import { updateWorkspace } from "@/app/actions"
import { InfoButton } from "@/components/info-button"
import type { ActionResult } from "@/lib/result"
import type { Workspace } from "@/lib/workspace"

const empty: ActionResult | null = null

export function SettingsForm({ workspace, mode, zones, readOnly = null }: { workspace: Workspace; mode: "general" | "privacy"; zones: string[]; readOnly?: string | null }) {
  const [state, action, pending] = useActionState(updateWorkspace, empty)
  return (
    <form action={action} className="stack">
      <fieldset disabled={readOnly != null} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
      {mode === "privacy" && <input type="hidden" name="company" value={workspace.company} />}
      {mode === "privacy" && <input type="hidden" name="practicalEffectPct" value={workspace.practicalEffectPct} />}
      {mode === "general" && <input type="hidden" name="privacyFloor" value={workspace.privacyFloor} />}
      {mode === "general" ? (
        <>
          <label className="field">
            <span>Company name</span>
            <input className="input" name="company" defaultValue={workspace.company} required />
          </label>
          <label className="field">
            <span>Bar: smallest change worth paying for (%)</span>
            <input className="input" name="practicalEffectPct" type="number" min={1} max={80} step={1} defaultValue={workspace.practicalEffectPct} required />
          </label>
          <label className="field">
            <span>Company time zone</span>
            <select className="input" name="timeZone" defaultValue={workspace.timeZone}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </label>
          <p className="form-note">Renewals use this time zone for today. A renewal date stays the same calendar day everywhere.</p>
          <p className="form-note">New studies copy the bar above. Existing studies keep theirs.</p>
        </>
      ) : (
        <>
          <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
            <label className="field" style={{ flex: 1 }}>
              <span>Privacy floor, people</span>
              <input className="input" name="privacyFloor" type="number" min={5} max={500} step={1} defaultValue={workspace.privacyFloor} required />
            </label>
            <InfoButton
              label="Privacy floor"
              lines={["New studies copy this floor.", "A study with confirmed groups keeps its own."]}
            />
          </div>
          <p className="form-note">Groups under this size are hidden in every result; minimum 5.</p>
        </>
      )}
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      {state?.ok && <p className="form-note">Saved.</p>}
      </fieldset>
      {readOnly ? (
        <p className="form-note">{readOnly}</p>
      ) : (
        <div className="row">
          <button className="btn" disabled={pending} type="submit">
            Save
          </button>
        </div>
      )}
    </form>
  )
}

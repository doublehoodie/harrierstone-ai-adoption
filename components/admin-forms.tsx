"use client"

import { useActionState, useState } from "react"
import { createClientCompany, inviteCompanyOwner, type AdminInviteResult } from "@/app/admin/actions"

function Result({ state }: { state: AdminInviteResult | null }) {
  const [copied, setCopied] = useState(false)
  if (!state) return null
  if (!state.ok) return <p className="form-error">{state.error}</p>
  return (
    <div className="stack">
      <p className="form-note">
        {state.emailed ? `Owner invitation for ${state.company} emailed to ${state.email}.` : `Email is not set up yet. Send this link to ${state.email} yourself.`} It works once, for 14 days.
      </p>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input className="input" readOnly value={state.link} onFocus={(event) => event.currentTarget.select()} aria-label="Invitation link" />
        <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(state.link).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  )
}

export function CreateCompanyForm() {
  const [state, action, pending] = useActionState(createClientCompany, null)
  return (
    <form action={action} className="stack">
      <label className="field">
        <span>Company name</span>
        <input className="input" name="name" required maxLength={80} />
      </label>
      <label className="field">
        <span>First owner's work email</span>
        <input className="input" name="email" type="email" required autoComplete="off" />
      </label>
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create and invite owner"}
        </button>
      </div>
      <Result state={state} />
    </form>
  )
}

export function InviteOwnerForm({ companyId }: { companyId: string }) {
  const [state, action, pending] = useActionState(inviteCompanyOwner, null)
  return (
    <form action={action} className="stack">
      <input type="hidden" name="companyId" value={companyId} />
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input className="input" name="email" type="email" required placeholder="owner@company.com" aria-label="Owner email" autoComplete="off" />
        <button className="btn btn-ghost" type="submit" disabled={pending}>
          {pending ? "Inviting…" : "Invite owner"}
        </button>
      </div>
      <Result state={state} />
    </form>
  )
}

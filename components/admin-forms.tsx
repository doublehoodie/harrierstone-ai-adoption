"use client"

import { useActionState, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { createClientCompany, deleteClientCompany, inviteCompanyOwner, pauseCompany, resumeCompany, saveAccount, staffCancelInvitation, type AdminInviteResult } from "@/app/admin/actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import type { CompanyAccount } from "@/lib/admin"
import { PLAN_LABEL } from "@/lib/admin-labels"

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

export function AccountForm({ companyId, account }: { companyId: string; account: CompanyAccount }) {
  const [state, action, pending] = useActionState(saveAccount, null)
  return (
    <form action={action} className="stack">
      <input type="hidden" name="companyId" value={companyId} />
      <div className="admin-form-grid">
        <label className="field">
          <span>Plan</span>
          <select className="input" name="plan" defaultValue={account.plan}>
            {(Object.keys(PLAN_LABEL) as (keyof typeof PLAN_LABEL)[]).map((plan) => (
              <option key={plan} value={plan}>
                {PLAN_LABEL[plan]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Yearly value (USD)</span>
          <input className="input" name="annualValue" inputMode="decimal" defaultValue={account.annualValue ?? ""} placeholder="24000" />
        </label>
        <label className="field">
          <span>Contract start</span>
          <input className="input" name="contractStart" type="date" defaultValue={account.contractStart ?? ""} />
        </label>
        <label className="field">
          <span>Contract end</span>
          <input className="input" name="contractEnd" type="date" defaultValue={account.contractEnd ?? ""} />
        </label>
        <label className="field">
          <span>Invoice or order reference</span>
          <input className="input" name="invoiceRef" maxLength={80} defaultValue={account.invoiceRef ?? ""} />
        </label>
      </div>
      <label className="field">
        <span>Internal notes</span>
        <textarea className="input" name="notes" rows={4} maxLength={2000} defaultValue={account.notes ?? ""} />
      </label>
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      {state?.ok && <p className="form-note">Saved.</p>}
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>
          Save account
        </button>
      </div>
    </form>
  )
}

export function AccessControl({ companyId, name, pausedAt }: { companyId: string; name: string; pausedAt: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState<"pause" | "delete" | null>(null)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function close() {
    setOpen(null)
    setError(null)
  }

  return (
    <div className="stack">
      <div className="row">
        {pausedAt ? (
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await resumeCompany(companyId)
                if (!result.ok) setError(result.error)
                else router.refresh()
              })
            }
          >
            Restore access
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setOpen("pause")}>
            Pause access
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-ghost-danger" onClick={() => setOpen("delete")}>
          Delete company
        </button>
      </div>
      {!open && error && <p className="form-error">{error}</p>}
      {open === "pause" && (
        <ConfirmDialog
          title={`Pause ${name}?`}
          confirmLabel="Pause access"
          phrase={name}
          danger={false}
          pending={pending}
          error={error}
          onCancel={close}
          onConfirm={(typed) =>
            start(async () => {
              const result = await pauseCompany(companyId, typed)
              if (!result.ok) setError(result.error)
              else {
                close()
                router.refresh()
              }
            })
          }
        >
          <p>Every member loses access straight away and sees that access is paused. Their data is kept, and Restore access brings everything back.</p>
          <p className="text-muted">The company's audit log records that HarrierStone paused it.</p>
        </ConfirmDialog>
      )}
      {open === "delete" && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          confirmLabel="Delete company"
          phrase={name}
          pending={pending}
          error={error}
          onCancel={close}
          onConfirm={(typed) =>
            start(async () => {
              const result = await deleteClientCompany(companyId, typed)
              if (result && !result.ok) setError(result.error)
            })
          }
        >
          <p>This deletes every study, tool, connection, invitation, audit entry and the account record, and removes everyone's access. It cannot be undone.</p>
          <p className="text-muted">Only the company name, who deleted it and when are kept.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

export function CancelInvitation({ companyId, invitationId }: { companyId: string; invitationId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="stack" style={{ gap: 4, alignItems: "flex-end" }}>
      <button
        type="button"
        className="btn btn-ghost btn-ghost-danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await staffCancelInvitation(companyId, invitationId)
            if (!result.ok) setError(result.error)
            else router.refresh()
          })
        }
      >
        Cancel
      </button>
      {error && <span className="form-error">{error}</span>}
    </span>
  )
}

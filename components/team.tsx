"use client"

import { useActionState, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { cancelInvitation, changeMemberRole, deleteCompanyData, inviteMember, removeTeamMember, resendInvitation, type InviteResult } from "@/app/team-actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { ROLE_LABEL, ROLE_NOTE } from "@/lib/permissions"
import type { Invitation, Member, Role } from "@/lib/repo"

const ROLE_ORDER: Role[] = ["owner", "study_lead", "finance_approver", "viewer"]

function day(iso: string | null): string {
  if (!iso) return "Never"
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

function InviteLink({ result }: { result: Extract<InviteResult, { ok: true }> }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="stack">
      <p className="form-note">
        {result.emailed ? `Invitation emailed to ${result.email}. You can also send this link yourself.` : `Email is not set up yet. Send this link to ${result.email} yourself.`} It works once, for 14 days, and only for that address.
      </p>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input className="input" readOnly value={result.link} onFocus={(event) => event.currentTarget.select()} aria-label="Invitation link" />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            void navigator.clipboard.writeText(result.link).then(() => setCopied(true))
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  )
}

export function TeamPanel({ members, invitations, me, canManage }: { members: Member[]; invitations: Invitation[]; me: string; canManage: boolean }) {
  const router = useRouter()
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(inviteMember, null)
  const [resent, setResent] = useState<InviteResult | null>(null)
  const [busy, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const owners = members.filter((member) => member.role === "owner").length

  function run(work: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null)
    start(async () => {
      const result = await work()
      if (!result.ok) setError(result.error ?? "That didn't work. Try again.")
      else {
        after?.()
        router.refresh()
      }
    })
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h2 className="font-semibold">Team</h2>
        <p className="form-note">Any number of people can hold any role. A company always keeps at least one owner.</p>
        <div className="work-table-wrap">
        <table className="work">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Last sign-in</th>
              {canManage && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const lastOwner = member.role === "owner" && owners === 1
              return (
                <tr key={member.userId}>
                  <td>
                    {member.email}
                    {member.userId === me && <span className="text-muted"> (you)</span>}
                  </td>
                  <td>
                    {canManage ? (
                      <select
                        className="input"
                        aria-label={`Role for ${member.email}`}
                        value={member.role}
                        disabled={busy || lastOwner}
                        title={lastOwner ? "Make someone else an owner first." : undefined}
                        onChange={(event) => run(() => changeMemberRole(member.userId, event.target.value))}
                      >
                        {ROLE_ORDER.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABEL[role]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      ROLE_LABEL[member.role]
                    )}
                  </td>
                  <td>{day(member.lastSignInAt)}</td>
                  {canManage && (
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn btn-ghost btn-ghost-danger"
                        disabled={busy || lastOwner}
                        title={lastOwner ? "Make someone else an owner first." : undefined}
                        onClick={() => setRemoving(member)}
                      >
                        {member.userId === me ? "Leave" : "Remove"}
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
        {error && <p className="form-error">{error}</p>}
      </section>

      {canManage && (
        <section className="card stack">
          <h2 className="font-semibold">Invite someone</h2>
          <form action={action} className="stack">
            <label className="field">
              <span>Work email</span>
              <input className="input" name="email" type="email" required autoComplete="off" />
            </label>
            <fieldset className="field">
              <span>Role</span>
              <div className="stack" style={{ gap: 8 }}>
                {ROLE_ORDER.map((role) => (
                  <label key={role} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 8 }}>
                    <input type="radio" name="role" value={role} defaultChecked={role === "viewer"} />
                    <span>
                      <strong>{ROLE_LABEL[role]}</strong>
                      <span className="form-note" style={{ display: "block" }}>
                        {ROLE_NOTE[role]}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {state && !state.ok && <p className="form-error">{state.error}</p>}
            <div className="row">
              <button className="btn" type="submit" disabled={pending}>
                {pending ? "Inviting…" : "Send invitation"}
              </button>
            </div>
            {state?.ok && <InviteLink result={state} />}
          </form>
        </section>
      )}

      {canManage && invitations.length > 0 && (
        <section className="card stack">
          <h2 className="font-semibold">Waiting to join</h2>
          <div className="work-table-wrap">
        <table className="work">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Expires</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {invitations.map((invite) => (
                <tr key={invite.id}>
                  <td>{invite.email}</td>
                  <td>{ROLE_LABEL[invite.role]}</td>
                  <td>{day(invite.expiresAt)}</td>
                  <td className="text-right">
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={() =>
                          start(async () => {
                            const result = await resendInvitation(invite.id)
                            setResent(result)
                            router.refresh()
                          })
                        }
                      >
                        New link
                      </button>
                      <button type="button" className="btn btn-ghost btn-ghost-danger" disabled={busy} onClick={() => run(() => cancelInvitation(invite.id))}>
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          {resent && !resent.ok && <p className="form-error">{resent.error}</p>}
          {resent?.ok && <InviteLink result={resent} />}
        </section>
      )}

      {removing && (
        <ConfirmDialog
          title={removing.userId === me ? "Leave this company?" : `Remove ${removing.email}?`}
          confirmLabel={removing.userId === me ? "Leave" : "Remove"}
          danger
          pending={busy}
          error={error}
          onCancel={() => {
            setRemoving(null)
            setError(null)
          }}
          onConfirm={() => run(() => removeTeamMember(removing.userId), () => setRemoving(null))}
        >
          <p>
            {removing.userId === me
              ? "You lose access straight away. An owner can invite you again."
              : "They lose access straight away. Their past changes stay in the audit log. You can invite them again."}
          </p>
        </ConfirmDialog>
      )}
    </div>
  )
}

export function DeleteCompany({ name }: { name: string }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <div className="row">
        <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>
          Delete company
        </button>
      </div>
      {open && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          confirmLabel="Delete company"
          phrase={name}
          pending={pending}
          error={error}
          onCancel={() => {
            setOpen(false)
            setError(null)
          }}
          onConfirm={(typed) =>
            start(async () => {
              const result = await deleteCompanyData(typed)
              if (result && !result.ok) setError(result.error ?? "The company could not be deleted.")
            })
          }
        >
          <p>This deletes every study, tool, connection, invitation and audit entry, and removes everyone's access. It cannot be undone. Export the data first if you need a copy.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

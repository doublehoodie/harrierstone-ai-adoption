"use client"

import { useActionState } from "react"
import { createGuestLink } from "@/app/admin/actions"

export function GuestLinkForm() {
  const [state, action, pending] = useActionState(createGuestLink, null)
  return (
    <form className="contact-form" action={action}>
      <label className="field">
        <span>Guest name or company</span>
        <input className="input" name="name" required maxLength={80} />
      </label>
      <label className="field">
        <span>Days valid</span>
        <input className="input" name="days" type="number" min={1} max={90} defaultValue={7} required />
      </label>
      {state?.error && <p className="form-error">{state.error}</p>}
      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Making the link" : "Make a link"}
      </button>
      {state?.url && (
        <p className="form-note">
          Send this link. It is shown only here. <a href={state.url}>{state.url}</a>
        </p>
      )}
    </form>
  )
}

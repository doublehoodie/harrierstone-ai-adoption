"use client"

import { useActionState } from "react"
import { signIn } from "@/app/access/actions"

export function AccessForm() {
  const [state, action, pending] = useActionState(signIn, null)
  return (
    <form className="contact-form" action={action}>
      <label className="field">
        <span>Email</span>
        <input className="input" name="email" type="email" autoComplete="username" required />
      </label>
      <label className="field">
        <span>Password</span>
        <input className="input" name="password" type="password" autoComplete="current-password" required />
      </label>
      {state?.error && <p className="form-error">{state.error}</p>}
      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  )
}

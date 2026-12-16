"use client"

import { useActionState } from "react"
import { sendSignInLink, signInWithProvider, type SignInState } from "@/app/auth/actions"

export function SignInForm({ next, email = "", providers }: { next: string; email?: string; providers: { google: boolean; microsoft: boolean } }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(sendSignInLink, null)

  if (state?.sent) {
    return (
      <div className="stack">
        <h2 className="font-semibold">Check your email</h2>
        <p className="text-sm">
          If <strong>{state.sent}</strong> has a HarrierStone account, a sign-in link is on its way. It works once, for one hour, in this browser.
        </p>
        <p className="form-note">No email after a few minutes? Check spam, or ask whoever invited you to resend the invitation.</p>
      </div>
    )
  }

  return (
    <div className="stack">
      <form className="contact-form" action={action}>
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>Work email</span>
          <input className="input" name="email" type="email" autoComplete="email" defaultValue={email} required />
        </label>
        {state?.error && <p className="form-error">{state.error}</p>}
        <button className="btn btn-block" type="submit" disabled={pending}>
          {pending ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
      {(providers.google || providers.microsoft) && (
        <form action={signInWithProvider} className="stack">
          <input type="hidden" name="next" value={next} />
          {providers.google && (
            <button className="btn btn-ghost btn-block" type="submit" name="provider" value="google">
              Continue with Google
            </button>
          )}
          {providers.microsoft && (
            <button className="btn btn-ghost btn-block" type="submit" name="provider" value="azure">
              Continue with Microsoft
            </button>
          )}
        </form>
      )}
    </div>
  )
}

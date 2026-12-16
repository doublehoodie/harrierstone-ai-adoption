"use client"

import { useState, useTransition } from "react"
import { acceptInvite } from "@/app/auth/actions"

export function AcceptInvite({ token, label }: { token: string; label: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="stack">
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const form = new FormData()
              form.set("token", token)
              const result = await acceptInvite(form)
              if (result && !result.ok) setError(result.error)
            })
          }
        >
          {pending ? "Joining…" : label}
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}

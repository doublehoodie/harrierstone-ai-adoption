"use client"

import { useState } from "react"

/** The key form on a connect link. Posts to the link's own address; the key never goes in the URL. */
export function ConnectByLink({ token, vendor }: { token: string; vendor: string }) {
  const [key, setKey] = useState("")
  const [pending, setPending] = useState(false)
  const [answer, setAnswer] = useState<{ ok: boolean; message: string } | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setAnswer(null)
    try {
      const response = await fetch(`/api/connect/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      })
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null
      setAnswer({ ok: body?.ok === true, message: body?.message ?? "Something went wrong. Try again." })
      if (body?.ok) setKey("")
    } catch {
      setAnswer({ ok: false, message: "HarrierStone couldn't be reached. Check your connection and try again." })
    } finally {
      setPending(false)
    }
  }

  if (answer?.ok) return <p className="lede">{answer.message}</p>
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        <span>{vendor} admin key</span>
        <input className="input" type="password" autoComplete="off" value={key} disabled={pending} onChange={(event) => setKey(event.target.value)} />
      </label>
      {answer && <p className="form-error">{answer.message}</p>}
      <div>
        <button className="btn" type="submit" disabled={pending || key.trim().length === 0}>
          {pending ? "Connecting…" : "Connect"}
        </button>
      </div>
    </form>
  )
}

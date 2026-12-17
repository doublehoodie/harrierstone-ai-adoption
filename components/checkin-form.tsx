"use client"

import { useState } from "react"
import { CHECKIN_INTRO, SCALE_LABELS, fillTool, type CheckInQuestion } from "@/lib/checkin"

/**
 * The check-in reply form. Every question can be left blank. Built for keyboard and screen reader use:
 * one fieldset per question, a real radio group, and status messages read out when they change.
 */
export function CheckInForm({ token, tool, questions, preview = false }: { token: string; tool: string; questions: CheckInQuestion[]; preview?: boolean }) {
  const [values, setValues] = useState<Record<number, number>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (preview) {
      setDone("This is a preview, so nothing was saved. People on the list get their own link.")
      return
    }
    setPending(true)
    setError(null)
    try {
      const answers = Object.entries(values).map(([question, value]) => ({ question: Number(question), value }))
      const response = await fetch(`/api/checkin/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers }),
      })
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (body?.ok) setDone("Thank you. Your answers were saved with your group's.")
      else setError(body?.error ?? "Your answers weren't saved. Try again in a minute.")
    } catch {
      setError("HarrierStone couldn't be reached. Check your connection and try again.")
    } finally {
      setPending(false)
    }
  }

  if (done) {
    return (
      <p className="lede" role="status">
        {done}
      </p>
    )
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <p className="lede">{CHECKIN_INTRO}</p>
      <ol className="stack" style={{ gap: "1.5rem", paddingLeft: 0, listStyle: "none" }}>
        {questions.map((question, index) => {
          const name = `q${question.number}`
          return (
            <li key={question.number}>
              <fieldset className="stack" style={{ gap: "0.5rem", border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontWeight: 600, marginBottom: "0.5rem" }}>
                  {index + 1}. {fillTool(question.text, tool)}
                </legend>
                {SCALE_LABELS.map((label, choice) => (
                  <label key={label} className="row text-sm" style={{ gap: "0.5rem", minHeight: "2rem" }}>
                    <input
                      type="radio"
                      name={name}
                      value={choice + 1}
                      checked={values[question.number] === choice + 1}
                      disabled={pending}
                      onChange={() => setValues((current) => ({ ...current, [question.number]: choice + 1 }))}
                    />
                    {label}
                  </label>
                ))}
                {values[question.number] != null && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={pending}
                      onClick={() =>
                        setValues((current) => {
                          const next = { ...current }
                          delete next[question.number]
                          return next
                        })
                      }
                    >
                      Clear this answer
                    </button>
                  </div>
                )}
              </fieldset>
            </li>
          )
        })}
      </ol>
      <p className="text-sm text-muted">Any question you leave blank is skipped.</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Sending" : "Send answers"}
        </button>
      </div>
    </form>
  )
}

/** Stops check-in email for the person this link went to. Nothing changes until they press the button. */
export function StopCheckIns({ token, company }: { token: string; company: string }) {
  const [state, setState] = useState<"idle" | "pending" | "done" | "failed">("idle")
  async function stop() {
    setState("pending")
    try {
      const response = await fetch(`/api/checkin/stop/${encodeURIComponent(token)}`, { method: "POST" })
      setState(response.ok ? "done" : "failed")
    } catch {
      setState("failed")
    }
  }
  if (state === "done") {
    return (
      <p className="lede" role="status">
        You won&apos;t get more check-in emails for this study from {company}.
      </p>
    )
  }
  return (
    <div className="stack">
      <p>Stop getting check-in emails for this study. Anything you already answered stays in your group&apos;s results.</p>
      {state === "failed" && (
        <p className="form-error" role="alert">
          That didn&apos;t work. Try again in a minute.
        </p>
      )}
      <div>
        <button type="button" className="btn btn-ghost" disabled={state === "pending"} onClick={stop}>
          Stop check-in emails
        </button>
      </div>
    </div>
  )
}

"use client"

import { useEffect, useState, useTransition } from "react"
import { enableCalendarFeed } from "@/app/tool-actions"

/** Settings → General. A private feed of renewal and cancel-by dates for Google Calendar or Outlook. */
export function CalendarFeed({ token }: { token: string | null }) {
  const [pending, start] = useTransition()
  const [origin, setOrigin] = useState("")
  const [copied, setCopied] = useState(false)
  useEffect(() => setOrigin(window.location.origin), [])

  if (!token) {
    return (
      <div className="stack">
        <p className="form-note">A private link for Google Calendar or Outlook. It lists each tool name with its renewal and cancel-by dates only.</p>
        <div className="row">
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => start(() => enableCalendarFeed())}>
            {pending ? "Working…" : "Create calendar link"}
          </button>
        </div>
      </div>
    )
  }

  const url = `${origin}/calendar/${token}`
  return (
    <div className="stack">
      <p className="form-note">Subscribe to this link in Google Calendar (Other calendars, From URL) or Outlook (Add calendar, Subscribe from web). Anyone with the link can see tool names and dates, so keep it private.</p>
      <div className="row">
        <input className="input" readOnly value={url} aria-label="Calendar link" onFocus={(event) => event.currentTarget.select()} />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={async () => {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  )
}

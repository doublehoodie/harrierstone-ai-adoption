"use client"

import { useState } from "react"

/** One control for weeks on file, retention, and last update. */
export function StreamInfo({
  weeks,
  retention,
  updated,
}: {
  weeks: number
  retention: number
  updated: string | null
}) {
  const [open, setOpen] = useState(false)
  const detail = [
    `${weeks} week${weeks === 1 ? "" : "s"} on file`,
    `Keep the last ${retention}`,
    updated ? `Updated ${updated}` : null,
  ]
    .filter(Boolean)
    .join(". ")

  return (
    <span className="stream-info">
      <button
        type="button"
        className="stream-info-btn"
        aria-expanded={open}
        aria-label="Stream details"
        onClick={() => setOpen((value) => !value)}
      >
        i
      </button>
      {open && (
        <span className="stream-info-pop" role="status">
          {detail}.
        </span>
      )}
    </span>
  )
}

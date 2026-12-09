"use client"

import { useState } from "react"

/** One control for stream coverage and the metric definition. */
export function StreamInfo({
  weeks,
  retention,
  updated,
  definition,
}: {
  weeks: number
  retention: number
  updated: string | null
  definition: string | null
}) {
  const [open, setOpen] = useState(false)
  const lines = [
    `${weeks} week${weeks === 1 ? "" : "s"} on file`,
    `Keep the last ${retention}`,
    updated ? `Updated ${updated}` : null,
    definition,
  ].filter((line): line is string => Boolean(line))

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
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </span>
  )
}

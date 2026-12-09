"use client"

import { useState } from "react"

/** One "i" control per panel for method, formulas, file columns, and caveats. */
export function InfoButton({ label, lines }: { label: string; lines: (string | null | false | undefined)[] }) {
  const [open, setOpen] = useState(false)
  const shown = lines.filter((line): line is string => Boolean(line))
  if (shown.length === 0) return null

  return (
    <span className="stream-info">
      <button
        type="button"
        className="stream-info-btn"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
      >
        i
      </button>
      {open && (
        <span className="stream-info-pop" role="status">
          {shown.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </span>
  )
}

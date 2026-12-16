"use client"

import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

/**
 * Every delete, remove, stop, end or pause goes through this dialog.
 * Pass `phrase` for anything that loses data: the button stays off until the name is typed exactly, and it is red.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  phrase,
  danger = Boolean(phrase),
  pending = false,
  error,
  onConfirm,
  onCancel,
}: {
  title: string
  children: ReactNode
  confirmLabel: string
  phrase?: string
  danger?: boolean
  pending?: boolean
  error?: string | null
  onConfirm: (typed: string) => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState("")
  const titleId = useId()
  const inputId = useId()
  const first = useRef<HTMLInputElement | HTMLButtonElement | null>(null)
  const ready = !phrase || typed.trim() === phrase.trim()

  useEffect(() => {
    first.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onCancel, pending])

  return createPortal(
    <div className="confirm-backdrop" role="presentation" onClick={() => !pending && onCancel()}>
      <div
        className="confirm-dialog stack"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        <div className="stack text-sm">{children}</div>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready && !pending) onConfirm(typed.trim())
          }}
        >
          {phrase && (
            <label className="field" htmlFor={inputId}>
              <span>
                To confirm, type <span className="confirm-phrase">{phrase}</span>
              </span>
              <input
                id={inputId}
                ref={(node) => {
                  first.current = node
                }}
                className="input"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                disabled={pending}
                onChange={(event) => setTyped(event.target.value)}
              />
            </label>
          )}
          {error && <p className="form-error">{error}</p>}
          <div className="row">
            <button type="submit" className={danger ? "btn btn-danger" : "btn"} disabled={!ready || pending}>
              {pending ? "Working…" : confirmLabel}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              ref={(node) => {
                if (!phrase) first.current = node
              }}
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

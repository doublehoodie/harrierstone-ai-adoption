"use client"

import Link from "next/link"
import { studyChecklist, type ChecklistItem } from "@/lib/checklist"
import type { Study } from "@/lib/types"

function ItemRow({
  item,
  href,
  onSelect,
}: {
  item: ChecklistItem
  href?: string
  onSelect?: (item: ChecklistItem) => void
}) {
  const body = (
    <>
      <span className={item.done ? "pill pill-good" : item.kind === "required" ? "pill pill-amber" : "pill"} aria-hidden>
        {item.done ? "Done" : item.kind === "required" ? "Required" : "Recommended"}
      </span>
      <div className="stack" style={{ gap: "0.15rem", flex: 1 }}>
        <strong>{item.label}</strong>
        <span className="text-sm text-muted">{item.detail}</span>
      </div>
    </>
  )

  if (onSelect) {
    return (
      <button type="button" className="row justify-between border-t border-line py-3 text-left w-full" onClick={() => onSelect(item)}>
        {body}
      </button>
    )
  }

  return (
    <Link href={href ?? "#"} className="row justify-between border-t border-line py-3 no-underline text-ink">
      {body}
    </Link>
  )
}

export function ChecklistPanel({
  study,
  onSelectFace,
}: {
  study: Study
  /** When set, clicking an item selects that canvas face instead of navigating. */
  onSelectFace?: (face: ChecklistItem["face"]) => void
}) {
  const items = studyChecklist(study)
  const requiredLeft = items.filter((item) => item.kind === "required" && !item.done)
  const recommendedLeft = items.filter((item) => item.kind === "recommended" && !item.done)

  return (
    <div className="stack">
      <header className="stack" style={{ gap: "0.35rem" }}>
        <h1 className="screen-title">Checklist</h1>
        <p className="screen-note">
          Required items gate Lock and go live. Recommended items help a reliable study and do not block.
        </p>
        <p className="text-sm text-muted">
          {requiredLeft.length === 0 ? "Required steps are complete." : `${requiredLeft.length} required ${requiredLeft.length === 1 ? "step" : "steps"} left.`}
          {recommendedLeft.length > 0 ? ` ${recommendedLeft.length} recommended still open.` : ""}
        </p>
      </header>

      <article className="card stack">
        <h2 className="font-semibold">Required</h2>
        {items
          .filter((item) => item.kind === "required")
          .map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              href={`/studies/${study.id}/canvas?face=${item.face}`}
              onSelect={onSelectFace ? (entry) => onSelectFace(entry.face) : undefined}
            />
          ))}
      </article>

      <article className="card stack">
        <h2 className="font-semibold">Recommended</h2>
        {items
          .filter((item) => item.kind === "recommended")
          .map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              href={`/studies/${study.id}/canvas?face=${item.face}`}
              onSelect={onSelectFace ? (entry) => onSelectFace(entry.face) : undefined}
            />
          ))}
      </article>
    </div>
  )
}

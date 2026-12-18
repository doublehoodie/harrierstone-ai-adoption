import type { Limit } from "@/lib/limits"

/** One line, with the explanation folded under it. Opens by click, tap or keyboard. */
export function LimitNote({ limit }: { limit: Limit | null }) {
  if (!limit) return null
  return (
    <details className="limit-note">
      <summary>{limit.summary}</summary>
      {limit.detail.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </details>
  )
}

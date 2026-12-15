/** One line of help under a title. Replaces the old "i" circle. */
export function InfoButton({ lines }: { label?: string; lines: (string | null | false | undefined)[] }) {
  const shown = lines.filter((line): line is string => Boolean(line))
  if (shown.length === 0) return null
  return <p className="help-line">{shown.join(" ")}</p>
}

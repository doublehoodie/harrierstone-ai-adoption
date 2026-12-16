import { InfoButton } from "@/components/info-button"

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
  return (
    <InfoButton
      label="Stream details"
      lines={[
        `${weeks} week${weeks === 1 ? "" : "s"} recorded, and the last ${retention} weeks are kept`,
        updated ? `Last updated ${updated}` : null,
        definition,
      ]}
    />
  )
}

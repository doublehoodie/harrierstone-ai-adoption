import type { Report } from "@/lib/analysis"
import { InfoButton } from "@/components/info-button"
import { modelHeading, useLabel } from "@/lib/chain"
import type { Study } from "@/lib/types"

function evidenceWord(evidence: Report["chain"]["links"][number]["evidence"]): string {
  if (evidence === "measured") return "Measured"
  if (evidence === "assumed") return "Assumed"
  return "Missing"
}

function methodLines(study: Study): string[] {
  const threshold = Math.round((study.useThreshold?.share ?? 0.5) * 100)
  return [
    `Use: who used the tool, against the use target (${threshold}%, ${study.useThreshold?.confirmed ? "confirmed" : "not yet confirmed"}).`,
    "Outcomes: work metrics locked before go-live, read against the group that waits when one exists.",
    "Value: already in dollars, converted with a named rate, or left as cost per outcome.",
    "Conditions and Experience explain the result. Outcomes decide it.",
    "The decision names where the chain broke: a use gap, an outcome gap, or a value gap. Otherwise the chain holds.",
    "The PDF and the calculations workbook repeat the same estimate. On the Estimate sheet, column B is a formula and column C is the published number.",
  ]
}

/** One-page chain reading for the report, the PDF, and the outcome screen. */
export function ChainView({ study, report }: { study: Study; report: Report }) {
  const graph = study.graph
  if (!graph) return null
  const investment = graph.nodes.find((node) => node.kind === "investment")
  const people = graph.nodes.filter((node) => node.kind === "people" && (node.arm === "treatment" || node.worker === "agent"))
  const uses = graph.nodes.filter((node) => node.kind === "use")
  const outcomes = graph.nodes.filter((node) => node.kind === "outcome")
  const value =
    graph.nodes.find((node) => node.kind === "value" && node.metricId === study.primaryMetricId) ??
    graph.nodes.find((node) => node.kind === "value")
  const verdict = graph.nodes.find((node) => node.kind === "verdict")
  const line = [
    investment?.title ?? study.tool ?? "Investment",
    people.map((node) => node.title).join(", ") || "People",
    uses.map(useLabel).join(", ") || "Use",
    outcomes.map((node) => node.title).join(", ") || "Outcomes",
    value?.title ?? "Value",
    verdict?.title ?? "Decision",
  ].join(" → ")
  return (
    <section className="card stack" aria-label="Chain view">
      <div className="row justify-between">
        <h3 className="font-semibold">{modelHeading()}</h3>
        <InfoButton label="How this study is measured" lines={methodLines(study)} />
      </div>
      <p className="text-sm">{line}</p>
      {report.chain.reason ? (
        <p className="text-sm">
          <span className="font-semibold">{report.chain.label}.</span> {report.chain.detail}
        </p>
      ) : (
        <p className="text-sm text-muted">No decision yet. It appears when the chain is in place.</p>
      )}
      {report.chain.valueLine && <p className="text-sm">{report.chain.valueLine}</p>}
      {report.chain.links.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {report.chain.links.map((link) => (
            <li key={link.title}>
              {link.title}: {evidenceWord(link.evidence)}. {link.note}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

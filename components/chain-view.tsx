import type { Report } from "@/lib/analysis"
import { modelHeading } from "@/lib/chain"
import type { Study } from "@/lib/types"

function evidenceWord(evidence: Report["chain"]["links"][number]["evidence"]): string {
  if (evidence === "measured") return "Measured"
  if (evidence === "assumed") return "Assumed"
  return "Missing"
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
    uses.map((node) => node.title).join(", ") || "Use",
    outcomes.map((node) => node.title).join(", ") || "Outcomes",
    value?.title ?? "Value",
    verdict?.title ?? "Verdict",
  ].join(" → ")
  return (
    <section className="card stack" aria-label="Chain view">
      <h3 className="font-semibold">{modelHeading()}</h3>
      <p className="text-sm">{line}</p>
      {report.chain.reason ? (
        <p className="text-sm">
          <span className="font-semibold">{report.chain.label}.</span> {report.chain.detail}
        </p>
      ) : (
        <p className="text-sm text-muted">The chain reason appears once this rollout reaches keep, expand, or cut.</p>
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

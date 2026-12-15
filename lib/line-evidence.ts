import type { Report } from "./analysis"
import type { ChainEdge, Study } from "./types"

export type LineEvidence = NonNullable<ChainEdge["evidence"]>

/** Weakest first. A bundled line shows the weakest link inside it. */
const RANK: Record<LineEvidence | "plain", number> = { broken: 0, missing: 1, assumed: 2, measured: 3, plain: 4 }

export const LINE_HINT: Record<LineEvidence | "plain", string> = {
  measured: "Measured. Both ends have data.",
  missing: "Not measured yet.",
  assumed: "Assumed, not measured.",
  broken: "Broken link.",
  plain: "Part of the chain.",
}

/**
 * How well the data backs a canvas line, from the study's latest analysis.
 * Use and people to an outcome follow that outcome's measured effect. Outcome to value follows the value link.
 * Other lines keep what the chain recorded.
 */
export function lineEvidence(study: Study, report: Report, edgeIds: string[]): LineEvidence | undefined {
  const nodes = new Map(study.graph.nodes.map((node) => [node.id, node]))
  const useKnown = report.chain.useRate != null && Number.isFinite(report.chain.useRate)
  const valueLink = report.chain.links[1]?.evidence
  let weakest: LineEvidence | "plain" = "plain"
  for (const id of edgeIds) {
    const edge = study.graph.edges.find((item) => item.id === id)
    if (!edge) continue
    const from = nodes.get(edge.from)
    const to = nodes.get(edge.to)
    let evidence: LineEvidence | undefined = edge.evidence
    if (evidence !== "broken" && from && to) {
      if (to.kind === "outcome" && (from.kind === "use" || from.kind === "people")) {
        const effect = report.effects.find((item) => item.metricId === to.metricId)
        evidence = useKnown && effect?.did != null ? "measured" : "missing"
      } else if (from.kind === "outcome" && to.kind === "value" && valueLink) {
        evidence = valueLink
      }
    }
    const level = evidence ?? "plain"
    if (RANK[level] < RANK[weakest]) weakest = level
  }
  return weakest === "plain" ? undefined : weakest
}

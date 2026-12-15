import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { analyze } from "./analysis"
import { LINE_HINT, lineEvidence } from "./line-evidence"
import { buildDemos } from "./synthetic"
import type { Study } from "./types"

function demo(id: string): Study {
  const study = buildDemos().find((item) => item.id === id)
  assert.ok(study)
  return study
}

function edgeInto(study: Study, metricId: string | null, fromKind: "use" | "people") {
  const target = study.graph.nodes.find((node) => node.kind === "outcome" && node.metricId === metricId)
  assert.ok(target)
  const edge = study.graph.edges.find((item) => item.to === target.id && study.graph.nodes.find((node) => node.id === item.from)?.kind === fromKind)
  assert.ok(edge)
  return edge
}

describe("line evidence", () => {
  it("marks the main outcome line measured once the study has a result", () => {
    const study = demo("northwind")
    const report = analyze(study)
    assert.ok(report.primary?.did != null)
    const edge = edgeInto(study, study.primaryMetricId, "use")
    assert.equal(edge.evidence, "missing")
    assert.equal(lineEvidence(study, report, [edge.id]), "measured")
  })

  it("keeps an outcome line missing when that outcome has no result", () => {
    const study = demo("northwind")
    const report = analyze(study)
    const edge = edgeInto(study, study.primaryMetricId, "use")
    const blank = { ...report, effects: report.effects.map((effect) => ({ ...effect, did: null })) }
    assert.equal(lineEvidence(study, blank, [edge.id]), "missing")
  })

  it("shows the weakest link in a bundled line", () => {
    const study = demo("northwind")
    const report = analyze(study)
    const measured = edgeInto(study, study.primaryMetricId, "use")
    const plain = study.graph.edges.find((item) => study.graph.nodes.find((node) => node.id === item.from)?.kind === "investment")
    assert.ok(plain)
    assert.equal(lineEvidence(study, report, [plain.id]), undefined)
    assert.equal(lineEvidence(study, report, [plain.id, measured.id]), "measured")
    const broken = { ...study, graph: { ...study.graph, edges: study.graph.edges.map((item) => (item.id === plain.id ? { ...item, evidence: "broken" as const } : item)) } }
    assert.equal(lineEvidence(broken, report, [plain.id, measured.id]), "broken")
  })

  it("keeps every hover message short", () => {
    for (const text of Object.values(LINE_HINT)) assert.ok(text.split(" ").length <= 6, text)
  })
})

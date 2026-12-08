import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { link, refreshGraph, validateChain } from "./chain"
import { blankStudy } from "./study"
import { buildDemos } from "./synthetic"
import type { ChainNode, StudyGraph } from "./types"

function emptyGraph(): StudyGraph {
  return { version: 1, lockedAt: null, amendments: [], nodes: [], edges: [] }
}

function add(graph: StudyGraph, node: ChainNode) {
  graph.nodes.push(node)
}

describe("chain links", () => {
  it("rejects a link the model does not allow", () => {
    const graph = emptyGraph()
    add(graph, { id: "investment", kind: "investment", title: "Cursor" })
    add(graph, { id: "outcome", kind: "outcome", title: "Cycle time" })
    const result = link(graph, "investment", "outcome")
    assert.ok("error" in result)
    assert.match(result.error, /does not connect/)
    assert.equal(graph.edges.length, 0)
  })

  it("rejects experience attached to an agent", () => {
    const graph = emptyGraph()
    add(graph, { id: "experience", kind: "experience", title: "Experience" })
    add(graph, { id: "agent", kind: "people", title: "Resolve", worker: "agent", headcount: 0 })
    const result = link(graph, "experience", "agent")
    assert.ok("error" in result)
    assert.match(result.error, /agent/)
  })

  it("allows use to connect to a work outcome", () => {
    const graph = emptyGraph()
    add(graph, { id: "use", kind: "use", title: "Weekly use" })
    add(graph, { id: "outcome", kind: "outcome", title: "Cycle time" })
    const result = link(graph, "use", "outcome", { rationale: "Drafting gets faster.", taskIds: ["t1"], evidence: "missing" })
    assert.ok("edge" in result)
    assert.equal(result.edge.rationale, "Drafting gets faster.")
  })
})

describe("validateChain", () => {
  it("keeps an unconfirmed default on the missing list", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    const missing = validateChain(study.graph, study.privacyFloor)
    assert.ok(missing.some((item) => item.toLowerCase().includes("confirm the use threshold")))
    assert.equal(study.useThreshold.share, 0.5)
    assert.equal(study.useThreshold.origin, "harrierstone_default")
    assert.equal(study.useThreshold.confirmed, false)
  })

  it("asks for a source and an owner on a rate", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "hr",
      investmentKind: "seats",
      tool: "Greenhouse AI",
      population: "Recruiting",
      owner: "Head of Talent",
    })
    study.useThreshold.confirmed = true
    refreshGraph(study)
    const value = study.graph.nodes.find((node) => node.kind === "value")
    assert.ok(value)
    value.conversion = { kind: "rate", amount: 40, unit: "hour", source: "", date: "", owner: "", isDefault: false, overrides: [] }
    const missing = validateChain(study.graph, study.privacyFloor)
    assert.ok(missing.some((item) => item.includes("source and an owner")))
  })

  it("flags a people group under 5", () => {
    const graph = emptyGraph()
    add(graph, { id: "use", kind: "use", title: "Use", threshold: { share: 0.5, basis: "seats", origin: "harrierstone_default", confirmed: true } })
    add(graph, { id: "outcome", kind: "outcome", title: "Time to fill", metricId: "hr.time_to_fill" })
    add(graph, { id: "value", kind: "value", title: "Not converted", conversion: { kind: "none" } })
    add(graph, { id: "comparison", kind: "comparison", title: "Held back" })
    add(graph, { id: "people", kind: "people", title: "Recruiting", worker: "person", headcount: 3, arm: "treatment" })
    link(graph, "use", "outcome")
    link(graph, "outcome", "value")
    link(graph, "comparison", "people")
    const missing = validateChain(graph, 5)
    assert.ok(missing.some((item) => item.includes("Recruiting") && item.includes("5")))
  })

  it("clears the missing list for a locked sample study", () => {
    for (const study of buildDemos()) {
      const missing = validateChain(study.graph, study.privacyFloor)
      assert.deepEqual(missing, [], `${study.id}: ${missing.join("; ")}`)
      assert.equal(study.useThreshold.confirmed, true)
      assert.equal(study.graph.lockedAt, study.design.lockedAt)
    }
  })

  it("uses a work-item bar for an agent", () => {
    const brightline = buildDemos().find((study) => study.id === "brightline")
    assert.ok(brightline)
    assert.equal(brightline.useThreshold.basis, "work_items")
    assert.equal(brightline.graph.nodes.some((node) => node.worker === "agent"), true)
    const experience = brightline.graph.nodes.find((node) => node.kind === "experience")
    const agent = brightline.graph.nodes.find((node) => node.worker === "agent")
    assert.ok(experience && agent)
    assert.equal(
      brightline.graph.edges.some((edge) => edge.from === experience.id && edge.to === agent.id),
      false,
    )
  })
})

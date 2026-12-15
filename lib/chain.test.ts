import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { CONDITION_ITEMS, applyConditionMark, canvasEdges, connectFaces, link, linkStaggeredJoin, refreshGraph, tidyLayout, validateChain } from "./chain"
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

  it("keeps held-back groups off the investment unless staggered", () => {
    const graph = emptyGraph()
    add(graph, { id: "investment", kind: "investment", title: "Cursor" })
    add(graph, { id: "people", kind: "people", title: "Mobile", worker: "person", headcount: 12, arm: "control" })
    const blocked = link(graph, "investment", "people")
    assert.ok("error" in blocked)
    const staggered = linkStaggeredJoin(graph, "people")
    assert.ok("edge" in staggered)
  })

  it("routes rollout groups through Use, not straight to Outcomes", () => {
    const graph = emptyGraph()
    add(graph, { id: "people", kind: "people", title: "Platform", worker: "person", headcount: 12, arm: "treatment" })
    add(graph, { id: "outcome", kind: "outcome", title: "Cycle time" })
    const result = link(graph, "people", "outcome")
    assert.ok("error" in result)
    assert.match(result.error, /through Use/)
  })
})

describe("validateChain", () => {
  it("treats a missing graph as incomplete", () => {
    const missing = validateChain(undefined)
    assert.ok(missing.some((item) => /canvas/i.test(item)))
  })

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
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" }]
    refreshGraph(study)
    const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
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
    const value = study.graph.nodes.find((node) => node.kind === "value" && node.metricId === study.primaryMetricId)
    assert.ok(value)
    value.conversion = { kind: "rate", amount: 40, unit: "hour", source: "", date: "", owner: "", isDefault: false, overrides: [] }
    const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
    assert.ok(missing.some((item) => item.includes("source and an owner")))
  })

  it("flags a people group under 5", () => {
    const graph = emptyGraph()
    add(graph, { id: "use", kind: "use", title: "Use", threshold: { share: 0.5, basis: "seats", origin: "harrierstone_default", confirmed: true } })
    add(graph, { id: "outcome", kind: "outcome", title: "Time to fill", metricId: "hr.time_to_fill" })
    add(graph, { id: "value", kind: "value", title: "Not converted", conversion: { kind: "none" }, metricId: "hr.time_to_fill" })
    add(graph, { id: "verdict", kind: "verdict", title: "Verdict" })
    add(graph, { id: "people", kind: "people", title: "Recruiting", worker: "person", headcount: 3, arm: "treatment" })
    link(graph, "use", "outcome")
    link(graph, "outcome", "value")
    link(graph, "value", "verdict")
    const missing = validateChain(graph, 5, "before_after")
    assert.ok(missing.some((item) => item.includes("Recruiting") && item.includes("5")))
  })

  it("clears the missing list for a locked sample study", () => {
    for (const study of buildDemos()) {
      const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
      assert.deepEqual(missing, [], `${study.id}: ${missing.join("; ")}`)
      assert.equal(study.useThreshold.confirmed, true)
      assert.equal(study.graph.lockedAt, study.design.lockedAt)
      assert.ok(study.graph.nodes.some((node) => node.kind === "verdict"))
      assert.ok(study.graph.nodes.filter((node) => node.kind === "value").length >= study.metrics.length)
      assert.equal(study.graph.nodes.some((node) => node.kind === "comparison"), false)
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

describe("editing rules", () => {
  it("requires a reason when the use threshold is more than 20 points from 50%", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" }]
    study.useThreshold = { share: 0.2, basis: "seats", origin: "client", confirmed: true }
    refreshGraph(study)
    for (const use of study.graph.nodes.filter((node) => node.kind === "use")) use.thresholdReason = undefined
    const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
    assert.ok(missing.some((item) => item.toLowerCase().includes("one-line reason")))
  })

  it("does not require a waiting group", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" }]
    study.useThreshold = { share: 0.5, basis: "seats", origin: "harrierstone_default", confirmed: true }
    refreshGraph(study)
    const missing = validateChain(study.graph, study.privacyFloor, study.design.type)
    assert.equal(missing.some((item) => item.toLowerCase().includes("hold a group")), false)
  })
})

describe("conditions", () => {
  it("links every condition to every rollout use node", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" },
      { id: "t2", name: "Product", roleId: "r1", headcount: 10, arm: "treatment" },
      { id: "t3", name: "Mobile", roleId: "r1", headcount: 8, arm: "control" },
    ]
    refreshGraph(study)
    const uses = study.graph.nodes.filter((node) => node.kind === "use").map((node) => node.id).sort()
    assert.equal(uses.length, 2)
    for (const item of CONDITION_ITEMS) {
      const targets = study.graph.edges.filter((edge) => edge.from === `condition-${item.id}`).map((edge) => edge.to).sort()
      assert.deepEqual(targets, uses, item.id)
    }
    assert.equal(
      study.graph.edges.some((edge) => edge.to === "use-people-t3"),
      false,
    )
  })

  it("keeps fact answers on the group that was marked", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" },
      { id: "t2", name: "Product", roleId: "r1", headcount: 10, arm: "treatment" },
    ]
    refreshGraph(study)
    const access = study.graph.nodes.find((node) => node.conditionId === "access")
    assert.ok(access)
    applyConditionMark(access, "t1", true, "2026-12-01", "Seats are on")
    applyConditionMark(access, "t2", false)
    assert.equal(access.marks?.find((mark) => mark.teamId === "t1")?.met, true)
    assert.equal(access.marks?.find((mark) => mark.teamId === "t2")?.met, false)
    assert.equal(access.marks?.find((mark) => mark.teamId === "t1")?.note, "Seats are on")
    assert.equal(access.met, null)
  })
})

describe("canvas layout", () => {
  it("shows Use, Value per outcome, and Verdict on the canvas", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.useThreshold.confirmed = true
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" }]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 12,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: true,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    study.metrics = [
      {
        id: "cycle",
        name: "Cycle time",
        description: "Days",
        unit: "days",
        direction: "lower_better",
        sourceHint: "Jira",
        custom: false,
        perPerson: false,
        costDenominator: false,
        costUnit: "day",
      },
    ]
    study.primaryMetricId = "cycle"
    refreshGraph(study)
    const faces = canvasEdges(study.graph)
    assert.ok(faces.some((edge) => edge.from.startsWith("use-") && edge.to.startsWith("outcome-")))
    assert.ok(study.graph.nodes.some((node) => node.kind === "use"))
    assert.ok(study.graph.nodes.some((node) => node.kind === "verdict"))
    assert.ok(study.graph.nodes.some((node) => node.id === "value-cycle"))
  })

  it("tidies nodes into layer columns", () => {
    const nodes: ChainNode[] = [
      { id: "investment", kind: "investment", title: "Cursor", x: 9, y: 9 },
      { id: "people", kind: "people", title: "Platform", arm: "treatment", worker: "person", headcount: 10, x: 1, y: 1 },
      { id: "use", kind: "use", title: "Use", x: 2, y: 2 },
    ]
    const tidied = tidyLayout(nodes)
    assert.ok((tidied[0].x ?? 0) < (tidied[1].x ?? 0))
    assert.ok((tidied[1].x ?? 0) < (tidied[2].x ?? 0))
  })

  it("connects People to Use through connectFaces", () => {
    const graph = emptyGraph()
    add(graph, { id: "people", kind: "people", title: "Platform", worker: "person", headcount: 10, arm: "treatment" })
    add(graph, { id: "use", kind: "use", title: "Use", threshold: { share: 0.5, basis: "seats", origin: "client", confirmed: true } })
    const result = connectFaces(graph, "people", "use")
    assert.ok("ok" in result)
  })
})

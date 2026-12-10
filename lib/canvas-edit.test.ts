import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { addGroup, mergePeople, splitGroup, splitPeople } from "./canvas-edit"
import { groupEdges, linkEnds, refreshGraph } from "./chain"
import { applyChainTemplate, chainTemplate } from "./chain-templates"
import { blankStudy } from "./study"

function pilot() {
  return blankStudy({
    company: "Acme",
    name: "Pilot",
    functionId: "engineering",
    investmentKind: "seats",
    tool: "Cursor",
    population: "Engineering",
    owner: "VP Engineering",
  })
}

describe("canvas groups", () => {
  it("refuses a group made of different kinds", () => {
    const study = pilot()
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
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const people = study.graph.nodes.find((node) => node.kind === "people")
    assert.ok(people)
    const grouped = addGroup(study.graph.groups, study.graph.nodes, ["investment", people.id], "Mixed")
    assert.deepEqual(grouped, { error: "Groups hold one kind of block." })
  })

  it("opens with collapsed default groups and one line between them", () => {
    const study = pilot()
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 20, arm: "treatment" },
      { id: "t2", name: "Mobile", roleId: "r1", headcount: 12, arm: "control" },
    ]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 32,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const first = study.graph.groups?.find((group) => group.id === "group-gets-it-first")
    const use = study.graph.groups?.find((group) => group.id === "group-use")
    assert.equal(first?.collapsed, true)
    assert.equal(first?.childIds.length, 1)
    assert.equal(use?.collapsed, true)
    const shown = groupEdges(study.graph)
    assert.equal(shown.filter((edge) => edge.from === "group-gets-it-first" && edge.to === "group-use").length, 1)
    const memberLinks = study.graph.edges.filter((edge) => edge.from === "people-t1" && edge.to === "use-people-t1")
    assert.equal(memberLinks.length, 1)
  })

  it("writes one use link per team when the groups are linked", () => {
    const study = pilot()
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 20, arm: "treatment" },
      { id: "t2", name: "Product", roleId: "r1", headcount: 16, arm: "treatment" },
    ]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 36,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    study.graph.edges = study.graph.edges.filter((edge) => !(edge.from.startsWith("people-") && edge.to.startsWith("use-")))
    const linked = linkEnds(study.graph, "group-gets-it-first", "group-use")
    assert.deepEqual(linked, { ok: true })
    const pairs = study.graph.edges.filter((edge) => edge.from.startsWith("people-") && edge.to.startsWith("use-")).map((edge) => `${edge.from}->${edge.to}`)
    assert.deepEqual(pairs.sort(), ["people-t1->use-people-t1", "people-t2->use-people-t2"])
  })

  it("splits a group into two", () => {
    const study = pilot()
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 20, arm: "treatment" },
      { id: "t2", name: "Product", roleId: "r1", headcount: 16, arm: "treatment" },
    ]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 36,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const next = splitGroup(study.graph.groups, "group-gets-it-first")
    assert.ok(!("error" in next))
    if ("error" in next) return
    const wave1 = next.find((group) => group.title === "Wave 1")
    const wave2 = next.find((group) => group.title === "Wave 2")
    assert.equal(wave1?.childIds.length, 1)
    assert.equal(wave2?.childIds.length, 1)
    assert.equal(wave2?.builtin, false)
  })

  it("groups nodes without changing links", () => {
    const study = pilot()
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" },
      { id: "t2", name: "Mobile", roleId: "r1", headcount: 10, arm: "control" },
    ]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 22,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const before = study.graph.edges.map((edge) => `${edge.from}->${edge.to}`)
    const ids = study.graph.nodes.filter((node) => node.kind === "people").map((node) => node.id)
    const grouped = addGroup(study.graph.groups, study.graph.nodes, ids, "Roster")
    assert.ok(!("error" in grouped))
    if ("error" in grouped) return
    study.graph.groups = grouped
    const roster = study.graph.groups.find((group) => group.title === "Roster")
    assert.equal(roster?.childIds.length, 2)
    assert.equal(roster?.kind, "people")
    assert.deepEqual(
      study.graph.edges.map((edge) => `${edge.from}->${edge.to}`),
      before,
    )
  })
})

describe("split and merge", () => {
  it("gives each new rollout group its own use node", () => {
    const study = pilot()
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 30, arm: "treatment" }]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 30,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.teamId === "t1" && item.kind === "people")
    assert.ok(node)
    const split = splitPeople(study, node.id, [
      { name: "Platform core", headcount: 18 },
      { name: "Platform web", headcount: 12 },
    ])
    assert.deepEqual(split, { ok: true })
    const uses = study.graph.nodes.filter((item) => item.kind === "use")
    assert.equal(uses.length, 2)
    assert.equal(
      study.teams.reduce((sum, team) => sum + team.headcount, 0),
      30,
    )
  })

  it("refuses a split that does not add up", () => {
    const study = pilot()
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 20, arm: "treatment" }]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 20,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.kind === "people")
    assert.ok(node)
    const split = splitPeople(study, node.id, [
      { name: "One", headcount: 12 },
      { name: "Two", headcount: 12 },
    ])
    assert.ok("error" in split)
  })

  it("merges groups that share an arm and a role", () => {
    const study = pilot()
    study.teams = [
      { id: "t1", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" },
      { id: "t2", name: "Product", roleId: "r1", headcount: 10, arm: "treatment" },
    ]
    study.roles = [
      {
        id: "r1",
        title: "Software Developer",
        headcount: 22,
        onetCode: null,
        onetTitle: null,
        confidence: 0,
        tasks: [],
        reviewed: false,
        autoMapped: false,
        overridden: false,
        mapSource: null,
      },
    ]
    refreshGraph(study)
    const ids = study.graph.nodes.filter((node) => node.kind === "people").map((node) => node.id)
    const merged = mergePeople(study, ids)
    assert.deepEqual(merged, { ok: true })
    assert.equal(study.teams.length, 1)
    assert.equal(study.teams[0].headcount, 22)
    assert.equal(study.graph.nodes.filter((node) => node.kind === "use").length, 1)
  })
})

describe("chain templates", () => {
  it("places Team A on the rollout and Team B on the hold-back", () => {
    const study = pilot()
    const template = chainTemplate("coding")
    assert.ok(template)
    applyChainTemplate(study, template)
    const first = study.teams.find((team) => team.name === "Team A")
    const wait = study.teams.find((team) => team.name === "Team B")
    assert.equal(first?.arm, "treatment")
    assert.equal(wait?.arm, "control")
    const uses = study.graph.nodes.filter((node) => node.kind === "use")
    assert.equal(uses.length, 1)
    assert.equal(uses[0].teamId, "team-a")
    assert.deepEqual(
      study.metrics.map((metric) => metric.name),
      ["PR cycle time", "PRs merged", "Change failure rate", "Time to first review"],
    )
    assert.ok(study.graph.nodes.some((node) => node.kind === "verdict"))
    assert.ok(study.graph.edges.some((edge) => edge.from === "use-people-team-a"))
  })

  it("reads support agent use as a share of eligible tickets", () => {
    const study = pilot()
    const template = chainTemplate("support")
    assert.ok(template)
    applyChainTemplate(study, template)
    assert.equal(study.useThreshold.basis, "work_items")
    assert.equal(study.investmentKind, "agent")
    assert.equal(study.teams.length, 2)
    assert.equal(study.graph.nodes.filter((node) => node.kind === "people").length, 2)
    assert.equal(study.graph.nodes.filter((node) => node.kind === "use").length, 1)
    assert.ok(study.graph.nodes.some((node) => node.kind === "use" && node.threshold?.basis === "work_items"))
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { addAgentNode, addGroup, addNamedTeam, addOutcomeChoice, alignNodes, mergePeople, moveTeamToArm, openGroup, setOptionalBlock, splitGroup, splitPeople, titleSlots, viewGroups } from "./canvas-edit"
import { CANVAS_MIN_H, CANVAS_W, STACK_GAP, groupEdges, linkEnds, refreshGraph, rememberUnlink, tidyCanvasLayout } from "./chain"
import { CHAIN_TEMPLATES, TEMPLATE_CATEGORIES, applyChainTemplate, chainTemplate } from "./chain-templates"
import { canvasSource } from "./node-source"
import { blankStudy } from "./study"
import { buildDemos } from "./synthetic"
import type { Study } from "./types"

type Box = { id: string; x: number; y: number; w: number; h: number; inside?: string }

function visibleBoxes(study: Study): Box[] {
  const hidden = new Set<string>()
  const boxes: Box[] = []
  for (const group of study.graph.groups ?? []) {
    boxes.push({
      id: group.id,
      x: group.x,
      y: group.y,
      w: group.collapsed ? CANVAS_W : group.width || 264,
      h: group.collapsed ? CANVAS_MIN_H : group.height || CANVAS_MIN_H,
    })
    if (group.collapsed) {
      for (const id of group.childIds) hidden.add(id)
    }
  }
  for (const node of study.graph.nodes) {
    if (hidden.has(node.id)) continue
    const parent = (study.graph.groups ?? []).find((group) => !group.collapsed && group.childIds.includes(node.id))
    boxes.push({
      id: node.id,
      x: node.x ?? 0,
      y: node.y ?? 0,
      w: CANVAS_W,
      h: CANVAS_MIN_H,
      inside: parent?.id,
    })
  }
  return boxes
}

function assertLayoutClear(study: Study, label: string) {
  const boxes = visibleBoxes(study)
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]
      const b = boxes[j]
      if (a.inside === b.id || b.inside === a.id) continue
      const hit = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
      assert.equal(hit, false, `${label}: ${a.id} overlaps ${b.id}`)
    }
  }
  const column = boxes.filter((box) => !box.inside)
  const byCol = new Map<number, Box[]>()
  for (const box of column) {
    const key = Math.round(box.x / 8) * 8
    const list = byCol.get(key) ?? []
    list.push(box)
    byCol.set(key, list)
  }
  for (const [, list] of byCol) {
    list.sort((a, b) => a.y - b.y)
    for (let i = 0; i < list.length - 1; i += 1) {
      const top = list[i]
      const bottom = list[i + 1]
      assert.ok(bottom.y >= top.y + top.h + STACK_GAP, `${label}: ${top.id} and ${bottom.id} need ${STACK_GAP}px`)
    }
  }
}

function allStudies(): Study[] {
  const studies = [...buildDemos()]
  for (const template of CHAIN_TEMPLATES) {
    const study = pilot()
    applyChainTemplate(study, template, { functionId: template.functionId ?? "engineering", tool: "Tool" })
    studies.push(study)
  }
  return studies
}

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

describe("template canvas adds", () => {
  it("adds a team that gets it first, with a Use block", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Platform", headcount: 12, arm: "treatment", titles: [{ title: "Software engineer", headcount: 12 }] })
    assert.equal("nodeId" in added, true)
    if (!("nodeId" in added)) return
    assert.equal(study.teams[0]?.arm, "treatment")
    assert.ok(study.graph.groups?.find((group) => group.id === "group-gets-it-first")?.childIds.includes(added.nodeId))
    assert.equal(study.graph.nodes.some((node) => node.id === `use-${added.nodeId}`), true)
  })

  it("adds a waiting team with no Use block", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Mobile", headcount: 8, arm: "control", titles: [] })
    assert.equal("nodeId" in added, true)
    if (!("nodeId" in added)) return
    assert.ok(study.graph.groups?.find((group) => group.id === "group-waits")?.childIds.includes(added.nodeId))
    assert.equal(study.graph.nodes.some((node) => node.kind === "use" && node.teamId === study.teams[0]?.id), false)
  })

  it("refuses a team under the privacy floor", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Tiny", headcount: 3, arm: "treatment", titles: [] })
    assert.equal("error" in added, true)
  })

  it("splits untitled lines across the headcount", () => {
    const slots = titleSlots("Software engineer\nProduct manager", 11)
    assert.equal("error" in slots, false)
    if ("error" in slots) return
    assert.equal(slots[0]?.headcount, 6)
    assert.equal(slots[1]?.headcount, 5)
  })

  it("adds a template outcome and its value block", () => {
    const study = pilot()
    study.metrics = study.metrics.filter((metric) => metric.id !== "eng.cycle_time")
    const added = addOutcomeChoice(study, { metricId: "eng.cycle_time" })
    assert.equal("nodeId" in added, true)
    assert.equal(study.metrics.some((metric) => metric.id === "eng.cycle_time"), true)
    assert.equal(study.graph.nodes.some((node) => node.id === "value-eng.cycle_time"), true)
  })

  it("adds a custom outcome", () => {
    const study = pilot()
    const before = study.metrics.length
    const added = addOutcomeChoice(study, { name: "Incidents", unit: "count", direction: "lower_better" })
    assert.equal(study.metrics.length, before + 1)
    assert.equal("nodeId" in added, true)
    if (!("nodeId" in added)) return
    const outcome = study.graph.nodes.find((node) => node.id === added.nodeId)
    assert.equal(outcome?.kind, "outcome")
    assert.equal(study.graph.nodes.some((node) => node.kind === "value" && node.metricId === outcome?.metricId), true)
  })

  it("adds an agent only on an agent study", () => {
    const seats = pilot()
    assert.equal("error" in addAgentNode(seats), true)
    const study = pilot()
    study.investmentKind = "agent"
    study.agentOnTeams = true
    refreshGraph(study)
    assert.equal(study.graph.nodes.some((node) => node.worker === "agent"), false)
    const added = addAgentNode(study)
    assert.equal("nodeId" in added, true)
    assert.equal(study.graph.nodes.some((node) => node.id === "people-agent"), true)
    assert.equal(study.graph.nodes.some((node) => node.id === "use-people-agent"), true)
  })

  it("moves a team to Waits and removes Use, then back", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Platform", headcount: 12, arm: "treatment", titles: [] })
    if (!("nodeId" in added)) return
    const moved = moveTeamToArm(study, added.nodeId, "control")
    assert.deepEqual(moved, { ok: true })
    assert.equal(study.teams[0]?.arm, "control")
    assert.equal(study.graph.nodes.some((node) => node.kind === "use"), false)
    assert.ok(study.graph.groups?.find((group) => group.id === "group-waits")?.childIds.includes(added.nodeId))
    assert.deepEqual(moveTeamToArm(study, added.nodeId, "treatment"), { ok: true })
    assert.equal(study.graph.nodes.some((node) => node.id === `use-${added.nodeId}`), true)
  })

  it("keeps an undersized team and an agent on their arm", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Platform", headcount: 12, arm: "treatment", titles: [] })
    if (!("nodeId" in added)) return
    study.privacyFloor = 20
    const blocked = moveTeamToArm(study, added.nodeId, "control")
    assert.equal("error" in blocked, true)
    assert.equal(study.teams[0]?.arm, "treatment")
    study.privacyFloor = 5
    study.investmentKind = "agent"
    study.agentOnTeams = false
    refreshGraph(study)
    const agent = moveTeamToArm(study, "people-agent", "control")
    assert.equal("error" in agent, true)
    assert.equal(study.graph.nodes.find((node) => node.id === "people-agent")?.arm, "treatment")
  })

  it("removes the check-in and conditions, then puts them back", () => {
    const study = pilot()
    addNamedTeam(study, { name: "Platform", headcount: 12, arm: "treatment", titles: [] })
    assert.equal(study.graph.nodes.some((node) => node.kind === "experience"), true)
    assert.ok((study.graph.groups ?? []).some((group) => group.id === "group-conditions"))
    setOptionalBlock(study, "experience", false)
    setOptionalBlock(study, "conditions", false)
    assert.equal(study.graph.nodes.some((node) => node.kind === "experience"), false)
    assert.equal(study.graph.nodes.some((node) => node.kind === "condition"), false)
    assert.equal(study.graph.edges.some((edge) => edge.from === "experience" || edge.from.startsWith("condition-")), false)
    assert.equal((study.graph.groups ?? []).some((group) => group.id === "group-conditions"), false)
    setOptionalBlock(study, "experience", true)
    setOptionalBlock(study, "conditions", true)
    assert.equal(study.graph.nodes.some((node) => node.id === "experience"), true)
    assert.ok(study.graph.edges.some((edge) => edge.from === "experience"))
    assert.ok((study.graph.groups ?? []).some((group) => group.id === "group-conditions" && group.childIds.length > 0))
    const uses = study.graph.nodes.filter((node) => node.kind === "use").map((node) => node.id)
    assert.ok(uses.length > 0)
    assert.ok(study.graph.edges.some((edge) => edge.from === "condition-access" && uses.includes(edge.to)))
  })

  it("keeps a removed member link out of the rebuilt chain", () => {
    const study = pilot()
    const added = addNamedTeam(study, { name: "Platform", headcount: 12, arm: "treatment", titles: [] })
    if (!("nodeId" in added)) return
    const outcome = study.graph.nodes.find((node) => node.kind === "outcome")
    assert.ok(outcome)
    const from = `use-${added.nodeId}`
    assert.equal(study.graph.edges.some((edge) => edge.from === from && edge.to === outcome?.id), true)
    rememberUnlink(study, from, outcome!.id)
    refreshGraph(study)
    assert.equal(study.graph.edges.some((edge) => edge.from === from && edge.to === outcome?.id), false)
    assert.ok(study.graph.edges.some((edge) => edge.from === from && edge.to !== outcome?.id))
  })
})

describe("chain templates", () => {
  it("places Team A on the rollout and Team B on the hold-back", () => {
    const study = pilot()
    const template = chainTemplate("coding")
    assert.ok(template)
    applyChainTemplate(study, template, { tool: "Cursor" })
    const first = study.teams.find((team) => team.name === "Team A")
    const wait = study.teams.find((team) => team.name === "Team B")
    assert.equal(first?.arm, "treatment")
    assert.equal(wait?.arm, "control")
    const uses = study.graph.nodes.filter((node) => node.kind === "use")
    assert.equal(uses.length, 1)
    assert.equal(uses[0].teamId, "team-a")
    assert.deepEqual(
      study.metrics.map((metric) => metric.name),
      ["PR cycle time", "PRs merged", "Change failure rate"],
    )
    assert.equal(uses[0].source?.adapterId, "cursor")
    assert.equal(uses[0].source?.connectionId, undefined)
    assert.equal(canvasSource(study, uses[0])?.label, "Connect")
    const outcome = study.graph.nodes.find((node) => node.kind === "outcome" && node.metricId === "eng.cycle_time")
    assert.equal(outcome?.source?.adapterId, "github")
    assert.ok(study.graph.nodes.some((node) => node.kind === "verdict"))
    assert.ok(study.graph.edges.some((edge) => edge.from === "use-people-team-a"))
    const firstMetric = study.metrics[0]
    assert.equal(study.graph.nodes.find((node) => node.kind === "value" && node.metricId === firstMetric.id)?.title, firstMetric.name)
  })

  it("reads support agent use as a share of eligible tickets", () => {
    const study = pilot()
    const template = chainTemplate("support-agent")
    assert.ok(template)
    applyChainTemplate(study, template, { tool: "Resolve" })
    assert.equal(study.useThreshold.basis, "work_items")
    assert.equal(study.useThreshold.share, 0.5)
    assert.equal(study.investmentKind, "agent")
    assert.equal(study.showExperience, false)
    assert.equal(study.teams.length, 2)
    assert.equal(study.graph.nodes.filter((node) => node.kind === "people" && node.worker === "agent").length, 1)
    assert.equal(study.graph.nodes.filter((node) => node.kind === "use").length, 1)
    assert.equal(study.graph.nodes.find((node) => node.kind === "use")?.id, "use-people-agent")
    assert.equal(study.graph.nodes.some((node) => node.kind === "experience"), false)
  })

  it("opens the chain in order with lines that miss the cards", () => {
    const study = pilot()
    const template = chainTemplate("company-assistant")
    assert.ok(template)
    applyChainTemplate(study, template, { functionId: "sales", tool: "ChatGPT Enterprise" })
    tidyCanvasLayout(study.graph)
    const groups = study.graph.groups ?? []
    assert.ok((groups.find((group) => group.id === "group-gets-it-first")?.childIds.length ?? 0) > 0)
    assert.ok((groups.find((group) => group.id === "group-use")?.childIds.length ?? 0) > 0)
    assert.ok((groups.find((group) => group.id === "group-outcomes")?.childIds.length ?? 0) > 0)
    assertLayoutClear(study, study.id)
    const boxes = visibleBoxes(study)
    const byId = new Map(boxes.map((box) => [box.id, box]))
    const order = ["investment", "group-gets-it-first", "group-use", "group-outcomes", "group-value", "verdict"]
    for (let i = 0; i < order.length - 1; i += 1) {
      const left = byId.get(order[i])
      const right = byId.get(order[i + 1])
      assert.ok(left && right)
      assert.ok(left.x + left.w <= right.x)
    }
    const experience = byId.get("experience")
    const investment = byId.get("investment")
    const first = byId.get("group-gets-it-first")
    const conditions = byId.get("group-conditions")
    const waits = byId.get("group-waits")
    assert.ok(experience && investment && first && conditions && waits)
    assert.equal(groups.find((group) => group.id === "group-gets-it-first")?.title, "Gets it first")
    assert.ok(experience.y + experience.h <= investment.y)
    assert.equal(experience.x, investment.x)
    assert.equal(conditions.x, first.x)
    assert.ok(conditions.y + conditions.h <= first.y)
    assert.equal(experience.y, conditions.y)
    assert.equal(waits.y, first.y + first.h + STACK_GAP)
    assert.equal(waits.x, first.x)
    for (const box of boxes) {
      assert.equal(box.x % 8, 0, `${box.id} x`)
      assert.equal(box.y % 8, 0, `${box.id} y`)
    }
  })

  it("keeps samples and templates clear when collapsed, expanded, or one group open", () => {
    for (const study of allStudies()) {
      tidyCanvasLayout(study.graph)
      for (const group of study.graph.groups ?? []) openGroup(study.graph, group.id, true)
      assertLayoutClear(study, `${study.id} collapsed`)

      for (const group of study.graph.groups ?? []) openGroup(study.graph, group.id, false)
      assertLayoutClear(study, `${study.id} expanded`)

      for (const group of study.graph.groups ?? []) openGroup(study.graph, group.id, true)
      for (const group of study.graph.groups ?? []) {
        openGroup(study.graph, group.id, false)
        assertLayoutClear(study, `${study.id} only ${group.id}`)
        openGroup(study.graph, group.id, true)
      }
    }
  })

  it("opens a group for viewing without changing the saved graph", () => {
    const study = buildDemos()[0]
    tidyCanvasLayout(study.graph)
    const group = (study.graph.groups ?? [])[0]
    assert.ok(group)
    assert.equal(group.collapsed, true)
    const before = JSON.stringify(study.graph)
    assert.equal(viewGroups(study.graph, {}), study.graph)
    assert.equal(viewGroups(study.graph, { [group.id]: false }), study.graph)
    const view = viewGroups(study.graph, { [group.id]: true })
    const opened = view.groups?.find((item) => item.id === group.id)
    assert.equal(opened?.collapsed, false)
    assert.ok((opened?.height ?? 0) > CANVAS_MIN_H)
    assert.equal(JSON.stringify(study.graph), before)
  })

  it("moving a block in a locked study adds no change entry", () => {
    const study = buildDemos().find((item) => item.design.locked)
    assert.ok(study)
    const before = study.postLiveChanges?.length ?? 0
    const node = study.graph.nodes.find((item) => item.kind === "investment")
    assert.ok(node)
    node.x = (node.x ?? 0) + 16
    node.y = (node.y ?? 0) + 16
    assert.equal(study.postLiveChanges?.length ?? 0, before)
  })

  it("align top keeps the blocks side by side", () => {
    const study = pilot()
    const nodes = study.graph.nodes.filter((node) => node.kind === "outcome").slice(0, 2)
    assert.equal(nodes.length, 2)
    nodes[0].x = 40
    nodes[0].y = 40
    nodes[1].x = 48
    nodes[1].y = 48
    const next = alignNodes(study.graph.nodes, nodes.map((node) => node.id), "top")
    const a = next.find((node) => node.id === nodes[0].id)
    const b = next.find((node) => node.id === nodes[1].id)
    assert.ok(a && b)
    assert.equal(a.y, b.y)
    const left = a.x! <= b.x! ? a : b
    const right = left === a ? b : a
    assert.ok(left.x! + CANVAS_W + STACK_GAP <= right.x!)
  })

  it("asks training and blank for a function", () => {
    assert.equal(chainTemplate("training")?.functionId, null)
    assert.equal(chainTemplate("blank")?.functionId, null)
    assert.equal(chainTemplate("coding")?.functionId, "engineering")
    assert.equal(TEMPLATE_CATEGORIES.some((item) => item.id === "blank"), false)
  })

  it("binds a connected account and keeps an unconnected one on Connect", () => {
    const study = pilot()
    const template = chainTemplate("company-assistant")
    assert.ok(template)
    applyChainTemplate(study, template, {
      functionId: "sales",
      tool: "ChatGPT Enterprise",
      connections: { chatgpt: { connected: true }, salesforce: { connected: false } },
    })
    const use = study.graph.nodes.find((node) => node.kind === "use")
    assert.equal(use?.source?.adapterId, "chatgpt")
    assert.equal(use?.source?.connectionId, "chatgpt")
    assert.equal(canvasSource(study, use!)?.label, "ChatGPT")
    const outcome = study.graph.nodes.find((node) => node.metricId === "sales.win_rate")
    assert.equal(outcome?.source?.adapterId, "salesforce")
    assert.equal(canvasSource(study, outcome!)?.label, "Connect")
    assert.equal(study.metrics[0]?.name, "Win rate")
  })

  it("uses the org teams when they exist and time to productivity for training", () => {
    const study = pilot()
    const template = chainTemplate("training")
    assert.ok(template)
    applyChainTemplate(study, template, {
      functionId: "hr",
      tool: "ChatGPT Enterprise",
      orgTeams: [
        { id: "recruiting", name: "Recruiting", headcount: 12, roleTitle: "Recruiter" },
        { id: "people-ops", name: "People ops", headcount: 8, roleTitle: "HR Manager" },
      ],
    })
    assert.equal(study.primaryMetricId, "ttp.tool_ramp")
    assert.equal(study.metrics[0]?.name, "Time to productivity")
    assert.equal(study.useThreshold.share, 0.8)
    assert.equal(study.teams.find((team) => team.id === "recruiting")?.arm, "treatment")
    assert.equal(study.teams.find((team) => team.id === "people-ops")?.arm, "control")
    const use = study.graph.nodes.find((node) => node.kind === "use")
    assert.equal(use?.source?.adapterId, "workday-learning")
    assert.equal(use?.source?.alsoAdapterId, "chatgpt")
    assert.equal(study.graph.nodes.some((node) => node.kind === "experience"), true)
  })
})

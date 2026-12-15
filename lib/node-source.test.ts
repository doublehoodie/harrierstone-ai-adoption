import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { studyChecklist } from "./checklist"
import { canvasSource, groupSourceFace, sourceFaceLabel, sourceFromChoice } from "./node-source"
import { blankStudy } from "./study"
import { buildDemos } from "./synthetic"
describe("node source", () => {
  it("labels a chosen account, a csv, and an empty node", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    const outcome = study.graph.nodes.find((node) => node.kind === "outcome")
    assert.ok(outcome)
    assert.equal(sourceFaceLabel(study, outcome), "No source yet")
    outcome.source = sourceFromChoice("github") ?? undefined
    assert.equal(sourceFaceLabel(study, outcome), "GitHub")
    outcome.source = sourceFromChoice("csv-outcomes") ?? undefined
    assert.equal(sourceFaceLabel(study, outcome), "CSV")
  })

  it("requires a source on use and outcome nodes that have no file yet", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    const gaps = studyChecklist(study).filter((item) => item.id.startsWith("source-"))
    assert.ok(gaps.length > 0)
    assert.ok(gaps.every((item) => item.nodeId && item.kind === "required" && !item.done))
  })

  it("shows a chosen source on the block and on its group", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    study.origin.outcomes = "synthetic"
    const outcome = study.graph.nodes.find((node) => node.kind === "outcome")
    const group = study.graph.groups?.find((item) => item.childIds.includes(outcome?.id ?? ""))
    assert.ok(outcome)
    assert.ok(group)
    assert.deepEqual(canvasSource(study, outcome), { filled: false, label: "" })
    assert.deepEqual(groupSourceFace(study, group), { filled: false, label: "" })
    outcome.source = { adapterId: "github" }
    assert.deepEqual(canvasSource(study, outcome), { filled: false, label: "Connect" })
    outcome.source = sourceFromChoice("github") ?? undefined
    assert.deepEqual(canvasSource(study, outcome), { filled: true, label: "GitHub" })
    assert.deepEqual(groupSourceFace(study, group), { filled: false, label: "GitHub" })
    for (const id of group.childIds) {
      const node = study.graph.nodes.find((item) => item.id === id)
      assert.ok(node)
      node.source = sourceFromChoice("github") ?? undefined
    }
    assert.deepEqual(groupSourceFace(study, group), { filled: true, label: "GitHub" })
    const other = study.graph.nodes.find((node) => node.id === group.childIds[0])
    assert.ok(other)
    other.source = sourceFromChoice("jira") ?? undefined
    assert.equal(groupSourceFace(study, group)?.label, "Several sources")
  })

  it("keeps an uploaded file as the canvas source", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    const outcome = study.graph.nodes.find((node) => node.kind === "outcome")
    assert.ok(outcome)
    study.origin.outcomes = "upload"
    assert.deepEqual(canvasSource(study, outcome), { filled: true, label: "CSV" })
  })

  it("does not flag sample studies that already have numbers", () => {
    for (const study of buildDemos()) {
      const gaps = studyChecklist(study).filter((item) => item.id.startsWith("source-") && !item.done)
      assert.deepEqual(gaps, [], study.id)
    }
  })
})

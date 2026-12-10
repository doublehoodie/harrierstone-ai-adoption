import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { studyChecklist } from "./checklist"
import { sourceFaceLabel, sourceFromChoice } from "./node-source"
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

  it("does not flag sample studies that already have numbers", () => {
    for (const study of buildDemos()) {
      const gaps = studyChecklist(study).filter((item) => item.id.startsWith("source-") && !item.done)
      assert.deepEqual(gaps, [], study.id)
    }
  })
})

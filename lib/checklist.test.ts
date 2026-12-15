import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { requiredChecklistGaps, studyChecklist } from "./checklist"
import { refreshGraph } from "./chain"
import { buildDemos } from "./synthetic"
import { blankStudy } from "./study"

describe("checklist", () => {
  it("leaves required gaps on a blank study", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    const gaps = requiredChecklistGaps(study)
    assert.ok(gaps.length > 0)
    assert.ok(studyChecklist(study).some((item) => item.id === "notice" && item.kind === "recommended" && !item.done))
  })

  it("clears required gaps for locked sample studies", () => {
    for (const study of buildDemos()) {
      assert.deepEqual(requiredChecklistGaps(study), [], `${study.id}: ${requiredChecklistGaps(study).join("; ")}`)
    }
  })

  it("warns when everyone gets it at once", () => {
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
    const item = studyChecklist(study).find((entry) => entry.id === "comparison")
    assert.equal(item?.kind, "recommended")
    assert.equal(item?.done, false)
    assert.equal(item?.detail, "Everyone at once")
    assert.equal(requiredChecklistGaps(study).some((gap) => gap.includes("Everyone at once")), false)
  })
})

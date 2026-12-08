import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { blankStudy } from "./study"
import { defaultMode, statusLabel, studyStatus } from "./status"
import { buildDemos } from "./synthetic"

describe("study status", () => {
  it("marks a blank study as draft", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    assert.equal(studyStatus(study), "draft")
    assert.equal(statusLabel("draft"), "Draft")
    assert.equal(defaultMode(study), "design")
  })

  it("marks locked sample studies as live or ended", () => {
    for (const study of buildDemos()) {
      const status = studyStatus(study)
      assert.ok(status === "live" || status === "ended", `${study.id} → ${status}`)
      assert.equal(statusLabel(status), status === "live" ? "Live" : "Ended")
    }
  })

  it("defaults ended studies to Read mode", () => {
    const ended = buildDemos().find((study) => studyStatus(study) === "ended")
    if (!ended) return
    assert.equal(defaultMode(ended), "read")
  })
})

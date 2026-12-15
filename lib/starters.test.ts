import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { applyStarter } from "./starters"
import { blankStudy } from "./study"

describe("starters", () => {
  it("loads time-to-productivity metrics as the primary", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Ramp",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    applyStarter(study, "time_to_productivity")
    assert.equal(study.question, "time_to_productivity")
    assert.equal(study.primaryMetricId, "ttp.tool_ramp")
    assert.ok(study.metrics.some((metric) => metric.id === "ttp.hire_ramp"))
    assert.ok(study.graph.nodes.some((node) => node.metricId === "ttp.tool_ramp"))
  })

  it("points financial return at a rate when the metric is not dollars", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Return",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Engineering",
      owner: "VP Engineering",
    })
    applyStarter(study, "financial_return")
    const value = study.graph.nodes.find((node) => node.kind === "value" && node.metricId === study.primaryMetricId)
    assert.ok(value)
    assert.equal(value.conversion?.kind, "none")
    const metric = study.metrics.find((item) => item.id === value.metricId)
    assert.equal(value.title, metric?.name)
  })
})

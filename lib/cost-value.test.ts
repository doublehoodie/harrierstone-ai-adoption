import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { validateChain } from "./chain"
import { sourceAdapter } from "./connectors"
import { applyContractRenewal, approvalLabel, contractAnnual, dealRevenue, defaultRate, loadedHourly, rateBlocksChain, rateSuggestions, ticketCost, weeklyFromAnnual } from "./cost-value"
import { canvasSource } from "./node-source"
import { blankStudy } from "./study"
import { refreshGraph } from "./chain"
import type { Study } from "./types"
import { defaultWorkspace, type Workspace } from "./workspace"

function pilot(): Study {
  return blankStudy({
    company: "Acme",
    name: "Pilot",
    functionId: "support",
    investmentKind: "seats",
    tool: "ChatGPT Enterprise",
    population: "Support",
    owner: "VP Support",
  })
}

describe("connect methods", () => {
  it("declares a method for each named source", () => {
    assert.equal(sourceAdapter("azure")?.method, "sign-in")
    assert.equal(sourceAdapter("azure")?.provider, "Microsoft")
    assert.equal(sourceAdapter("gcp-billing")?.provider, "Google")
    assert.equal(sourceAdapter("salesforce")?.method, "sign-in")
    assert.equal(sourceAdapter("github")?.method, "sign-in")
    assert.equal(sourceAdapter("openai-api")?.method, "admin-key")
    assert.equal(sourceAdapter("anthropic-api")?.method, "admin-key")
    assert.equal(sourceAdapter("cursor")?.method, "admin-key")
    assert.equal(sourceAdapter("chatgpt")?.method, "contract")
    assert.equal(sourceAdapter("copilot-m365")?.method, "contract")
    assert.equal(sourceAdapter("gemini")?.method, "contract")
    assert.equal(sourceAdapter("github-copilot")?.method, "app-install")
    assert.equal(sourceAdapter("github-copilot-seats")?.method, "contract")
    assert.equal(sourceAdapter("cursor-seats")?.method, "contract")
    assert.equal(sourceAdapter("snowflake")?.method, "warehouse")
    assert.equal(sourceAdapter("bigquery")?.method, "warehouse")
    assert.equal(sourceAdapter("databricks")?.method, "warehouse")
    assert.equal(sourceAdapter("csv-spend")?.method, "file")
    assert.equal(sourceAdapter("zylo")?.method, "admin-key")
    assert.equal(sourceAdapter("productiv")?.name, "Productiv")
    assert.equal(sourceAdapter("workday-financials")?.name, "Workday Financials")
    assert.equal(sourceAdapter("aws")?.name, "AWS")
  })
})

describe("investment cost", () => {
  it("turns a seat price into a year and a week", () => {
    assert.equal(contractAnnual(30, 10), 3600)
    assert.equal(weeklyFromAnnual(5200), 100)
  })

  it("writes the contract renewal onto the portfolio investment", () => {
    const study = pilot()
    const workspace: Workspace = {
      ...defaultWorkspace(),
      investments: [
        {
          id: "inv-1",
          name: "ChatGPT Enterprise",
          tool: "ChatGPT Enterprise",
          vendor: "OpenAI",
          kind: "seats",
          functionId: "support",
          seats: 1,
          costAnnual: 0,
          renewalDate: "2026-01-01",
          owner: "VP Support",
          goLiveDate: "2026-06-01",
          rolloutTeamIds: [],
          waitingTeamIds: [],
          useThreshold: 0.5,
          spendYtd: 0,
          studyId: null,
          billing: { amount: 0, basis: "total", period: "year" },
          renewsEveryMonths: 12,
          endsOn: null,
          noticeDays: null,
          autoRenews: true,
          archived: false,
        },
      ],
    }
    const updated = applyContractRenewal(workspace, study, "2027-06-01", 3600, 10)
    assert.equal(updated?.renewalDate, "2027-06-01")
    assert.equal(updated?.costAnnual, 3600)
    assert.equal(updated?.seats, 10)
  })
})

describe("value from finance", () => {
  it("suggests an hourly average and a support or sales helper", () => {
    assert.equal(loadedHourly(2000), 50)
    assert.equal(ticketCost(10000, 200), 50)
    assert.equal(dealRevenue(8000, 0.25), 2000)
    assert.ok(rateSuggestions("engineering").every((item) => item.id === "hour"))
    assert.ok(rateSuggestions("support").some((item) => item.id === "ticket"))
    assert.ok(rateSuggestions("sales").some((item) => item.id === "deal"))
  })

  it("lets a default rate through and still asks for a source on a blank rate", () => {
    const study = pilot()
    refreshGraph(study)
    const value = study.graph.nodes.find((node) => node.kind === "value")
    assert.ok(value)
    const fallback = defaultRate(2000, "2026-12-14")
    assert.ok(fallback)
    assert.equal(approvalLabel(fallback), "Default, not approved by finance")
    assert.equal(rateBlocksChain(fallback), false)
    value.conversion = fallback
    assert.equal(validateChain(study.graph, study.privacyFloor, study.design.type).some((item) => item.includes("source and an owner")), false)
    value.conversion = { kind: "rate", amount: 40, unit: "hour", source: "", date: "", owner: "", isDefault: false, overrides: [] }
    assert.equal(rateBlocksChain(value.conversion), true)
    value.conversion = { ...value.conversion, approval: "approved", owner: "Ada Finance", date: "2026-12-14", source: "Finance note" }
    assert.equal(approvalLabel(value.conversion), "Approved by Ada Finance on 2026-12-14")
    value.conversion = { ...value.conversion, approval: "pending" }
    assert.equal(approvalLabel(value.conversion), "Not yet approved")
  })

  it("shows Waiting for the admin on the block", () => {
    const study = pilot()
    refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.kind === "investment")
    assert.ok(node)
    node.source = { adapterId: "chatgpt", waitingFor: "Avery Admin" }
    assert.equal(canvasSource(study, node)?.label, "Waiting for Avery Admin")
  })
})

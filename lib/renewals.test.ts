import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { annualCost, calendarMarks, cancelBy, feedEvents, nextRenewal, renewalFeedIcs, renewalsBetween, shiftByMonths, upcomingRenewals } from "./renewals"
import { normalizeWorkspace, type PortfolioInvestment } from "./workspace"

function tool(overrides: Partial<PortfolioInvestment> = {}): PortfolioInvestment {
  return {
    id: "inv-1",
    name: "Cursor",
    tool: "Cursor",
    vendor: "Secret Vendor",
    kind: "seats",
    functionId: "engineering",
    seats: 10,
    costAnnual: 192000,
    billing: { amount: 192000, basis: "total", period: "year" },
    renewalDate: "2027-01-31",
    renewsEveryMonths: 1,
    endsOn: null,
    noticeDays: null,
    autoRenews: true,
    archived: false,
    owner: "Secret Owner",
    goLiveDate: "2026-01-01",
    rolloutTeamIds: [],
    waitingTeamIds: [],
    useThreshold: 0.5,
    spendYtd: 0,
    studyId: null,
    ...overrides,
  }
}

describe("renewal dates", () => {
  it("keeps the day of the month and uses the last day when the month is shorter", () => {
    assert.equal(shiftByMonths("2027-01-31", 1), "2027-02-28")
    assert.equal(shiftByMonths("2024-01-31", 1), "2024-02-29")
    assert.equal(shiftByMonths("2027-01-31", 2), "2027-03-31")
    assert.equal(shiftByMonths("2024-01-31", 2), "2024-03-31")
  })

  it("steps every 3 months and a custom interval", () => {
    const quarterly = tool({ renewsEveryMonths: 3 })
    assert.deepEqual(renewalsBetween(quarterly, "2027-01-01", "2027-12-31"), [
      "2027-01-31",
      "2027-04-30",
      "2027-07-31",
      "2027-10-31",
    ])
    const custom = tool({ renewalDate: "2027-01-15", renewsEveryMonths: 2 })
    assert.deepEqual(renewalsBetween(custom, "2027-01-01", "2027-06-30"), ["2027-01-15", "2027-03-15", "2027-05-15"])
  })

  it("stops after endsOn", () => {
    const ended = tool({ endsOn: "2027-02-28" })
    assert.deepEqual(renewalsBetween(ended, "2027-01-01", "2027-12-31"), ["2027-01-31", "2027-02-28"])
    assert.equal(nextRenewal(ended, "2027-03-01"), null)
  })

  it("returns the next renewal on or after a date in the past", () => {
    const monthly = tool({ renewalDate: "2026-01-31" })
    assert.equal(nextRenewal(monthly, "2027-03-01"), "2027-03-31")
    const once = tool({ renewalDate: "2026-01-31", renewsEveryMonths: null })
    assert.equal(nextRenewal(once, "2027-03-01"), null)
    assert.equal(nextRenewal(once, "2026-01-31"), "2026-01-31")
  })
})

describe("upcoming renewals strip", () => {
  it("lists a monthly tool once per month for 12 months, soonest first", () => {
    const monthly = tool({ id: "m", tool: "Monthly", renewalDate: "2026-12-20" })
    const yearly = tool({ id: "y", tool: "Yearly", renewalDate: "2027-03-01", renewsEveryMonths: 12 })
    const rows = upcomingRenewals([yearly, monthly], "2026-12-15")
    assert.equal(rows.filter((row) => row.investment.id === "m").length, 12)
    assert.equal(rows.filter((row) => row.investment.id === "y").length, 1)
    assert.equal(rows[0].date, "2026-12-20")
    assert.deepEqual(rows.map((row) => row.date), [...rows.map((row) => row.date)].sort())
  })

  it("stops after Stop renewals and leaves out removed tools", () => {
    const stopped = tool({ renewalDate: "2026-12-20", endsOn: "2027-02-15" })
    assert.deepEqual(upcomingRenewals([stopped], "2026-12-15").map((row) => row.date), ["2026-12-20", "2027-01-20"])
    assert.equal(upcomingRenewals([tool({ archived: true })], "2026-12-15").length, 0)
  })
})

describe("billing and notice", () => {
  it("computes annual cost from monthly and per-seat billing", () => {
    assert.equal(annualCost({ amount: 40, basis: "seat", period: "month" }, 10), 4800)
    assert.equal(annualCost({ amount: 1000, basis: "total", period: "month" }, 10), 12000)
    assert.equal(annualCost({ amount: 5000, basis: "total", period: "year" }, 10), 5000)
    assert.equal(annualCost({ amount: 200, basis: "total", period: "once" }, 10), 200)
  })

  it("counts back the notice period", () => {
    assert.equal(cancelBy("2027-02-07", 30), "2027-01-08")
    assert.equal(cancelBy("2027-02-07", null), null)
  })

  it("gives existing records a yearly repeat and no notice period", () => {
    const workspace = normalizeWorkspace({
      investments: [
        {
          id: "a",
          name: "A",
          tool: "A",
          vendor: "V",
          kind: "seats",
          functionId: "hr",
          seats: 2,
          costAnnual: 1200,
          renewalDate: "2027-01-01",
          owner: "O",
          goLiveDate: "2026-01-01",
          rolloutTeamIds: [],
          waitingTeamIds: [],
          useThreshold: 0.5,
          spendYtd: 0,
          studyId: null,
        } as unknown as PortfolioInvestment,
      ],
    })
    const saved = workspace.investments[0]
    assert.equal(saved.renewsEveryMonths, 12)
    assert.equal(saved.autoRenews, true)
    assert.equal(saved.noticeDays, null)
    assert.equal(saved.costAnnual, 1200)
    assert.equal(workspace.timeZone, "America/New_York")
    assert.equal(workspace.calendarToken, null)
  })
})

describe("calendar month and feed", () => {
  it("includes a later occurrence of a repeating tool", () => {
    const repeating = tool({ id: "inv-cursor", renewalDate: "2026-11-14", noticeDays: 30 })
    const marks = calendarMarks([repeating], "2027-01-01", "2027-01-31")
    assert.ok(marks.some((mark) => mark.kind === "renewal" && mark.date === "2027-01-14"))
    assert.ok(marks.some((mark) => mark.kind === "cancel" && mark.date === "2026-12-15") === false)
    const february = calendarMarks([repeating], "2027-02-01", "2027-02-28")
    assert.ok(february.some((mark) => mark.kind === "renewal" && mark.date === "2027-02-14"))
    const januaryCancel = calendarMarks([repeating], "2027-01-01", "2027-01-31")
    assert.ok(januaryCancel.some((mark) => mark.kind === "cancel" && mark.date === "2027-01-15" && mark.renewalDate === "2027-02-14"))
  })

  it("lists each of the next 24 months and leaves private terms out of the file", () => {
    const repeating = tool({ renewalDate: "2027-01-31", noticeDays: 7, seats: 80 })
    const events = feedEvents([repeating], "2027-01-15")
    const renewals = events.filter((event) => event.summary === "Cursor Renewal")
    assert.equal(renewals.length, 24)
    assert.equal(renewals[0].date, "2027-01-31")
    assert.equal(renewals[23].date, "2028-12-31")
    assert.ok(events.some((event) => event.summary === "Cancel by: Cursor" && event.date === "2027-01-24"))
    const ics = renewalFeedIcs([repeating], "2027-01-15", new Date("2027-01-15T12:00:00Z"))
    assert.equal(ics.includes("RRULE"), false)
    assert.equal(ics.includes("192000"), false)
    assert.equal(ics.includes("Secret Vendor"), false)
    assert.equal(ics.includes("Secret Owner"), false)
    assert.ok(ics.includes("SUMMARY:Cursor Renewal"))
    assert.ok(ics.includes("SUMMARY:Cancel by: Cursor"))
  })
})

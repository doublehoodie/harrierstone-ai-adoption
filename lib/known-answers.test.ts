import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { analyze, calculation } from "./analysis"
import { refreshGraph } from "./chain"
import { weeksFrom } from "./dates"
import { detectableChange, fitWeeks, reshuffle, resemblanceOf, tRow, type TeamWeeks, type WeekMean } from "./estimate"
import { METHOD_VERSION, segmentOf } from "./method"
import { blankStudy } from "./study"
import type { Study } from "./types"

/*
 * Datasets small enough to work out by hand. The arithmetic is written next to each one, so a reviewer can
 * check the answer without reading the code. A failure here means a published number would change:
 * raise METHOD_VERSION and say so in docs/METHOD.md.
 */

const PRE = weeksFrom("2026-06-22", 8)
const POST = weeksFrom("2026-08-17", 8)

const weeks = (periods: string[], values: number[]): WeekMean[] => periods.map((period, index) => ({ period, value: values[index], weight: 40 }))
const close = (actual: number | null | undefined, expected: number, within = 1e-9) => {
  assert.ok(actual != null && Math.abs(actual - expected) <= within, `${actual} is not ${expected}`)
}

describe("known answers: the arithmetic", () => {
  it("works out the change, the range and the degrees of freedom", () => {
    // Waits is 10 every week, so the gap is Gets it first minus 10.
    // Before: -1, +1, +1, -1. Average 0, squares 4, variance 4/3.
    // After: the same, 6 lower. Average -6, variance 4/3.
    // Neighbours, per block: (-1)(1) + (1)(1) + (1)(-1) = -1. Resemblance = -2/8 + 2/8 = 0, so nothing is widened.
    // Standard error = sqrt(4/3/4 + 4/3/4) = sqrt(2/3). Welch = (2/3)^2 / (2 x (1/3)^2 / 3) = 6, so t = 2.45.
    const flat = [10, 10, 10, 10]
    const fit = fitWeeks(weeks(PRE.slice(4), [9, 11, 11, 9]), weeks(POST, [3, 5, 5, 3]), weeks(PRE.slice(4), flat), weeks(POST.slice(0, 4), flat), true)
    close(fit.did, -6)
    close(fit.resemblance, 0)
    close(fit.se, Math.sqrt(2 / 3))
    close(fit.df, 6)
    assert.equal(fit.tCrit, 2.45)
    close(fit.ciLow, -6 - 2.45 * Math.sqrt(2 / 3))
    close(fit.ciHigh, -6 + 2.45 * Math.sqrt(2 / 3))
  })

  it("widens the range when a week resembles the one before it", () => {
    // Each block is +1, +1, -1, -1. Neighbours: 1 - 1 + 1 = 1. Resemblance = 2/8 + 2/8 = 0.5.
    // Multiplier = 1.5/0.5 = 3. Standard error = sqrt(2/3 x 3) = sqrt(2). Degrees of freedom = 6/3 = 2, so t = 4.3.
    const flat = [10, 10, 10, 10]
    const fit = fitWeeks(weeks(PRE.slice(4), [11, 11, 9, 9]), weeks(POST, [5, 5, 3, 3]), weeks(PRE.slice(4), flat), weeks(POST.slice(0, 4), flat), true)
    close(fit.did, -6)
    close(fit.resemblance, 0.5)
    close(fit.inflation, 3)
    close(fit.se, Math.SQRT2)
    close(fit.df, 2)
    close(fit.ciHigh, -6 + 4.3 * Math.SQRT2)
  })

  it("does not count weeks as neighbours across a missing week", () => {
    // The same values with a hole in the middle: 1 and 1 left, no product across the hole. (1 + 1)/4 + 2/4 is capped at 0.8.
    const gaps = [1, 1, -1, -1]
    const apart = [PRE[0], PRE[1], PRE[3], PRE[4]].map((period, index) => ({ period, gap: gaps[index] }))
    assert.equal(resemblanceOf([apart]), 0.8)
    // All in a row: (1 - 1 + 1)/4 + 2/4 = 0.75.
    close(resemblanceOf([PRE.slice(0, 4).map((period, index) => ({ period, gap: gaps[index] }))]), 0.75)
  })

  it("leaves out a shock that hits both groups in the same week", () => {
    const shock = [0, 9, -4, 2, 7, -8, 3, 1]
    const fit = fitWeeks(
      weeks(PRE, shock.map((s) => 20 + s)),
      weeks(POST, shock.map((s) => 15 + s)),
      weeks(PRE, shock.map((s) => 12 + s)),
      weeks(POST, shock.map((s) => 12 + s)),
      true,
    )
    close(fit.did, -5)
    close(fit.se, 0)
  })

  it("uses only weeks both groups have", () => {
    const fit = fitWeeks(weeks(PRE.slice(0, 3), [10, 10, 99]), weeks(POST, [8, 8]), weeks(PRE.slice(0, 2), [10, 10]), weeks(POST, [10, 10]), true)
    assert.equal(fit.nPre, 2)
    close(fit.did, -2)
  })

  it("steps down the t table, never up", () => {
    assert.equal(tRow(1)[1], 12.71)
    assert.equal(tRow(7.9)[1], 2.45)
    assert.equal(tRow(8)[1], 2.31)
    assert.equal(tRow(5000)[1], 1.98)
  })

  it("works out the smallest detectable change", () => {
    // Gaps -1, 1, 1, -1: variance 4/3, resemblance -1/4 + 2/4 = 0.25, multiplier 1.25/0.75 = 5/3.
    // Standard error = sqrt(4/3 x (1/4 + 1/4) x 5/3) = sqrt(10/9). Degrees of freedom = 3/(5/3) = 1.8, so t = 12.71 and 1.376.
    const gaps = [-1, 1, 1, -1].map((gap, index) => ({ period: PRE[index], gap }))
    close(detectableChange(gaps, 4), (12.71 + 1.376) * Math.sqrt(10 / 9))
  })
})

function team(name: string, treated: boolean, before: number, after: number): TeamWeeks {
  return { id: name, name, treated, pre: PRE.slice(0, 2).map(() => ({ value: before, n: 10 })), post: POST.slice(0, 2).map(() => ({ value: after, n: 10 })) }
}

describe("known answers: the reshuffle check", () => {
  it("finds one split in twenty when every team that got it moved and no other did", () => {
    const check = reshuffle([team("A", true, 10, 6), team("B", true, 10, 6), team("C", true, 10, 6), team("D", false, 10, 10), team("E", false, 10, 10), team("F", false, 10, 10)], 5)
    assert.deepEqual([check?.splits, check?.atLeastAsLarge, check?.share, check?.passed], [20, 1, 0.05, true])
    close(check?.rows.find((row) => row.actual)?.change, -4)
  })

  it("fails when one team carries the whole change", () => {
    // Only A moved, by 12. Every split that puts A first shows the same 4, and 10 of the 20 do.
    const check = reshuffle([team("A", true, 20, 8), team("B", true, 10, 10), team("C", true, 10, 10), team("D", false, 10, 10), team("E", false, 10, 10), team("F", false, 10, 10)], 5)
    assert.deepEqual([check?.atLeastAsLarge, check?.share, check?.passed], [10, 0.5, false])
  })

  it("says so when there are too few ways to split the teams", () => {
    const check = reshuffle([team("A", true, 10, 6), team("B", true, 10, 6), team("C", false, 10, 10), team("D", false, 10, 10)], 5)
    assert.deepEqual([check?.splits, check?.enough, check?.passed], [6, false, null])
  })

  it("draws the same splits every time when there are too many to try", () => {
    const many = Array.from({ length: 18 }, (_, index) => team(`T${index}`, index < 9, 10, index < 9 ? 6 + (index % 3) : 10 - (index % 2)))
    const first = reshuffle(many, 5)
    assert.equal(first?.possible, 48620)
    assert.equal(first?.splits, 5000)
    assert.equal(new Set(first?.rows.map((row) => row.first.join())).size, 5000)
    assert.equal(first?.rows.filter((row) => row.actual).length, 1)
    assert.deepEqual(reshuffle(many, 5), first)
  })
})

interface Case {
  /** Weekly hours for each team that gets it first, then each that waits: before and after. */
  first: [number, number][]
  waits: [number, number][]
  used?: number
  rate?: number
  spend?: number
  headcount?: number
  postWeeks?: number
  planned?: number
}

/** Alternates by one around the level, so a range exists but stays narrow. */
const WOBBLE = [-1, 1, 1, -1, -1, 1, 1, -1]

/** Six teams of 20, hours per task, lower is better, and a bar of 10%. */
function study(input: Case): Study {
  const out = blankStudy({ company: "Test Co", name: "Known answer", functionId: "engineering", investmentKind: "seats", tool: "Tool", population: "Engineering", owner: "VP Engineering", rolloutDate: "2026-08-17" })
  out.metrics = [{ id: "hours", name: "Hours per task", description: "", direction: "lower_better", unit: "hours", sourceHint: "Test", custom: true, perPerson: false, costDenominator: false, costUnit: "task" }]
  out.primaryMetricId = "hours"
  out.metricsLocked = true
  out.registeredAt = "2026-07-01"
  out.design.locked = true
  out.design.lockedAt = "2026-08-01"
  out.design.practicalEffectPct = 0.1
  out.design.plannedPostWeeks = input.planned ?? 8
  out.useThreshold = { ...out.useThreshold, basis: "seats", share: 0.5, confirmed: true }
  out.otherSpend = input.spend ?? 1000
  const headcount = input.headcount ?? 20
  const add = (levels: [number, number][], arm: "treatment" | "control") =>
    levels.forEach(([before, after], index) => {
      const id = `${arm}-${index}`
      out.teams.push({ id, name: `${arm === "treatment" ? "First" : "Wait"} ${index + 1}`, roleId: "r", headcount, arm })
      const wobble = arm === "treatment" ? 0.1 : 0
      PRE.forEach((period, week) => out.outcomes.push({ period, teamId: id, metricId: "hours", value: before + WOBBLE[week] * wobble, n: headcount }))
      POST.slice(0, input.postWeeks ?? 8).forEach((period, week) => {
        out.outcomes.push({ period, teamId: id, metricId: "hours", value: after + WOBBLE[week] * wobble, n: headcount })
        if (arm === "treatment") out.usage.push({ period, teamId: id, activeUsers: Math.round(headcount * (input.used ?? 0.8)), sessionsPerUser: 12, breadth: 0.6, seatCost: 10, tokenCost: 0 })
      })
    })
  add(input.first, "treatment")
  add(input.waits, "control")
  refreshGraph(out)
  const value = out.graph.nodes.find((node) => node.kind === "value")
  if (value && input.rate != null) {
    value.metricId = "hours"
    value.conversion = { kind: "rate", amount: input.rate, unit: "hour", source: "Finance note", owner: "VP Finance", date: "2026-07-01", approval: "approved" } as typeof value.conversion
  }
  return out
}

const HELD: [number, number][] = [[10, 10], [10, 10], [10, 10]]
const MOVED: [number, number][] = [[10, 7], [10, 7], [10, 7]]

describe("known answers: the readings", () => {
  it("cleared the bar: hours fell by 3 against a bar of 1", () => {
    const report = analyze(study({ first: MOVED, waits: HELD }))
    close(report.primary?.did, -3)
    close(report.bar, 1)
    assert.equal(report.reading, "cleared_bar")
    assert.equal(report.readingLabel, "Cleared the bar")
    assert.equal(report.methodVersion, METHOD_VERSION)
    assert.equal(report.settled, true)
  })

  it("below the bar: hours fell by 0.2 against a bar of 1", () => {
    const report = analyze(study({ first: [[10, 9.8], [10, 9.8], [10, 9.8]], waits: HELD }))
    close(report.primary?.did, -0.2)
    assert.equal(report.reading, "below_bar")
  })

  it("can't tell yet: hours fell by exactly the bar, so the range covers both sides", () => {
    const report = analyze(study({ first: [[10, 9], [10, 9], [10, 9]], waits: HELD }))
    close(report.primary?.did, -1)
    assert.equal(report.reading, "cant_tell")
  })

  it("not fairly tested: hours fell by 3, but 30% used it against a target of 50%", () => {
    const report = analyze(study({ first: MOVED, waits: HELD, used: 0.3 }))
    assert.equal(report.reading, "not_fairly_tested")
  })

  it("reads so far while the planned weeks are still coming in", () => {
    const report = analyze(study({ first: MOVED, waits: HELD, postWeeks: 4 }))
    assert.equal(report.final, false)
    assert.equal(report.settled, false)
    assert.equal(report.readingLabel, "Cleared the bar so far")
    assert.equal(analyze(study({ first: MOVED, waits: HELD, postWeeks: 4, planned: 4 })).final, true)
  })
})

describe("known answers: where the chain breaks", () => {
  it("use: too few people used it", () => {
    assert.equal(analyze(study({ first: MOVED, waits: HELD, used: 0.3 })).chain.reason, "use_gap")
  })

  it("outcome: people used it and the outcome stayed short of the bar", () => {
    assert.equal(analyze(study({ first: [[10, 9.8], [10, 9.8], [10, 9.8]], waits: HELD })).chain.reason, "outcome_gap")
  })

  // Worth: 3 hours x 60 people x 8 weeks = 1,440 hours. At $1 an hour, $1,440.
  // Spend: $10 a week for 3 teams over 8 weeks is $240, plus other spend.
  it("value: the outcome cleared the bar and is worth less than it cost", () => {
    assert.equal(analyze(study({ first: MOVED, waits: HELD, rate: 1, spend: 1300 })).chain.reason, "value_gap")
  })

  it("none: use, outcome and value all line up", () => {
    const report = analyze(study({ first: MOVED, waits: HELD, rate: 1, spend: 1100 }))
    assert.equal(report.spend.total, 1340)
    assert.equal(report.chain.reason, "chain_holds")
  })
})

describe("known answers: what withholds a reading", () => {
  const withheld = (target: Study, rule: string) => {
    const report = analyze(target)
    assert.equal(report.reading, "cant_tell")
    assert.ok(report.rules.includes(rule), report.rules.join())
  }

  it("one team carrying the whole change", () => {
    withheld(study({ first: [[16, 4], [7, 7], [7, 7]], waits: HELD }), "reshuffle")
  })

  it("still checks the split of teams while weeks are coming in", () => {
    withheld(study({ first: [[16, 4], [7, 7], [7, 7]], waits: HELD, postWeeks: 4 }), "reshuffle")
  })

  it("does not withhold a reading below the bar for looking like any other split", () => {
    const report = analyze(study({ first: HELD, waits: HELD }))
    assert.equal(report.reading, "below_bar")
    assert.ok(!report.rules.includes("reshuffle"))
  })

  it("groups below the minimum size", () => withheld(study({ first: MOVED, waits: HELD, headcount: 4 }), "no_treatment"))
  it("one week after go-live", () => withheld(study({ first: MOVED, waits: HELD, postWeeks: 1 }), "no_data"))

  it("a change after the groups were locked", () => {
    const target = study({ first: MOVED, waits: HELD })
    target.amendments.push({ at: "2026-09-01", note: "Moved a team.", what: "design" } as Study["amendments"][number])
    withheld(target, "amended")
  })

  it("no group that waits", () => {
    const target = study({ first: MOVED, waits: [] })
    target.design.type = "before_after"
    withheld(target, "no_comparison")
  })

  it("groups already moving apart before go-live", () => {
    const target = study({ first: MOVED, waits: HELD })
    target.outcomes = target.outcomes.map((row) =>
      row.teamId.startsWith("treatment") ? { ...row, value: PRE.includes(row.period) ? 20 - PRE.indexOf(row.period) : 12 } : row,
    )
    withheld(target, "pretrend")
  })
})

describe("known answers: adoption segments", () => {
  it("places a team by the written rules, whatever the other teams do", () => {
    assert.equal(segmentOf(4.9, 0.9), "light")
    assert.equal(segmentOf(5, 0.1), "selective")
    assert.equal(segmentOf(10, 0.49), "selective")
    assert.equal(segmentOf(10, 0.5), "embedded")
    const report = analyze(study({ first: MOVED, waits: HELD }))
    assert.deepEqual(report.segments.map((row) => [row.id, row.n]), [["embedded", 60]])
  })
})

describe("known answers: the workbook", () => {
  it("publishes the same fit and splits as the report", () => {
    const target = study({ first: MOVED, waits: HELD })
    const report = analyze(target)
    const calc = calculation(target)
    assert.deepEqual(calc.metrics.find((metric) => metric.primary)?.fit, report.primary?.fit)
    assert.deepEqual(calc.reshuffle, report.reshuffle)
  })
})

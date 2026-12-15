import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { analyze, calculation } from "./analysis"
import { parseCsv, parseOrgCsv, parseOutcomeCsv } from "./csv"
import { weeksFrom } from "./dates"
import { mapTitle, ontologyVersion } from "./ontology"
import { readingClass } from "./format"
import { courseOf } from "./method"
import { baselineGap, baselineReady, weekCounts } from "./progress"
import { blankStudy } from "./study"
import { buildDemos, fileNextDay } from "./synthetic"
import type { Metric, Study } from "./types"

function metric(partial: Partial<Metric> & Pick<Metric, "id" | "name" | "direction" | "unit">): Metric {
  return {
    description: partial.name,
    sourceHint: "Test",
    custom: true,
    perPerson: false,
    costDenominator: false,
    costUnit: "unit",
    ...partial,
  }
}

function study(): Study {
  const next = blankStudy({
    company: "Test Co",
    name: "Test study",
    functionId: "engineering",
    investmentKind: "seats",
    tool: "Tool",
    population: "Engineering",
    owner: "VP Engineering",
    rolloutDate: "2026-08-17",
  })
  next.metrics = [metric({ id: "cycle", name: "Cycle time", direction: "lower_better", unit: "hours" })]
  next.primaryMetricId = "cycle"
  next.metricsLocked = true
  next.registeredAt = "2026-07-01"
  next.design.locked = true
  next.design.lockedAt = "2026-08-01"
  next.design.practicalEffectPct = 0.1
  next.teams = [
    { id: "t", name: "Rollout", roleId: "r", headcount: 40, arm: "treatment" },
    { id: "c", name: "Holdout", roleId: "r", headcount: 40, arm: "control" },
  ]
  return next
}

function addWeeks(target: Study, teamId: string, periods: string[], value: number, metricId = "cycle", n = 40) {
  for (const period of periods) {
    target.outcomes.push({ period, teamId, metricId, value, n })
  }
}

const pre = weeksFrom("2026-06-22", 8)
const post = weeksFrom("2026-08-17", 8)

describe("readings", () => {
  it("estimates a noiseless difference-in-differences and clears the bar", () => {
    const target = study()
    addWeeks(target, "t", pre, 10)
    addWeeks(target, "t", post, 6)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 9)
    const report = analyze(target)
    assert.equal(report.primary?.did, -3)
    assert.equal(report.reading, "cleared_bar")
    assert.ok(report.rules.includes("favorable"))
  })

  it("clears the bar when the comparison group is not a candidate", () => {
    const target = study()
    target.design.expandIntoControl = false
    addWeeks(target, "t", pre, 10)
    addWeeks(target, "t", post, 6)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 9)
    const report = analyze(target)
    assert.equal(report.reading, "cleared_bar")
  })

  it("reads below the bar for a powered null when money was spent", () => {
    const target = study()
    target.metrics = [metric({ id: "win", name: "Win rate", direction: "higher_better", unit: "share" })]
    target.primaryMetricId = "win"
    target.otherSpend = 12000
    addWeeks(target, "t", pre, 0.24, "win")
    addWeeks(target, "t", post, 0.24, "win")
    addWeeks(target, "c", pre, 0.24, "win")
    addWeeks(target, "c", post, 0.24, "win")
    const report = analyze(target)
    assert.equal(report.reading, "below_bar")
    assert.ok(report.rules.includes("benefit_ruled_out"))
  })

  it("cannot tell from a before/after", () => {
    const target = study()
    target.design.type = "before_after"
    target.teams = target.teams.filter((team) => team.arm === "treatment")
    addWeeks(target, "t", pre, 10)
    addWeeks(target, "t", post, 6)
    const report = analyze(target)
    assert.equal(report.reading, "cant_tell")
    assert.ok(report.rules.includes("no_comparison"))
  })

  it("cannot tell after an amendment", () => {
    const target = study()
    target.amendments.push({ at: "2026-09-01", note: "Swapped the primary metric.", what: "metrics" })
    addWeeks(target, "t", pre, 10)
    addWeeks(target, "t", post, 6)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 9)
    const report = analyze(target)
    assert.equal(report.reading, "cant_tell")
    assert.ok(report.rules.includes("amended"))
  })

  it("hides groups under the privacy floor", () => {
    const target = study()
    target.teams.push({ id: "tiny", name: "Tiny", roleId: "r", headcount: 4, arm: "treatment" })
    addWeeks(target, "t", pre, 10)
    addWeeks(target, "t", post, 10)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 10)
    addWeeks(target, "tiny", pre, 100, "cycle", 4)
    addWeeks(target, "tiny", post, 100, "cycle", 4)
    const report = analyze(target)
    assert.equal(report.primary?.did, 0)
    assert.ok(report.suppressed.some((line) => line.includes("Tiny")))
  })

  it("refuses a rollout group under five people", () => {
    const target = study()
    target.teams = [
      { id: "t", name: "Rollout", roleId: "r", headcount: 4, arm: "treatment" },
      { id: "c", name: "Holdout", roleId: "r", headcount: 40, arm: "control" },
    ]
    addWeeks(target, "t", pre, 10, "cycle", 4)
    addWeeks(target, "t", post, 6, "cycle", 4)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 9)
    const report = analyze(target)
    assert.equal(report.reading, "cant_tell")
    assert.ok(report.rules.includes("no_treatment"))
  })

  it("flags a smooth pre-trend that already explains the change", () => {
    const target = study()
    target.design.practicalEffectPct = 1
    const rising = [10, 12, 14, 16, 18, 20, 22, 24]
    pre.forEach((period, index) => target.outcomes.push({ period, teamId: "t", metricId: "cycle", value: rising[index], n: 40 }))
    addWeeks(target, "t", post, 24)
    addWeeks(target, "c", pre, 10)
    addWeeks(target, "c", post, 10)
    const report = analyze(target)
    assert.equal(report.reading, "cant_tell")
    assert.ok(report.rules.includes("pretrend"), report.reasons.join(" "))
  })

  it("does not claim causation in the copy", () => {
    for (const demo of buildDemos()) {
      const report = analyze(demo)
      const blob = `${report.title} ${report.lede} ${report.reasons.join(" ")} ${report.warnings.join(" ")} ${report.chain.detail} ${report.chain.valueLine}`
      assert.doesNotMatch(blob, /proves|caused by|statistically significant/i)
    }
  })
})

describe("demo studies", () => {
  const demos = Object.fromEntries(buildDemos().map((demo) => [demo.id, analyze(demo)]))

  it("gives every sample study a cost and an approved value rate", () => {
    for (const demo of buildDemos().filter((item) => item.company === "My company" || item.id === "northwind" || item.id === "keel")) {
      const investment = demo.graph.nodes.find((node) => node.kind === "investment")
      const value =
        demo.graph.nodes.find((node) => node.kind === "value" && node.metricId === demo.primaryMetricId) ??
        demo.graph.nodes.find((node) => node.kind === "value")
      const annual = investment?.annualCost ?? (investment?.costLines ?? []).reduce((sum, line) => sum + line.annual, 0)
      assert.ok(annual > 0, `${demo.id} needs an annual cost`)
      assert.equal(value?.conversion?.kind, "rate", `${demo.id} needs a value rate`)
      if (value?.conversion?.kind === "rate") {
        assert.equal(value.conversion.approval, "approved", `${demo.id} value rate must be approved`)
      }
    }
  })

  it("northwind clears the bar and records Expand", () => {
    assert.equal(demos.northwind.reading, "cleared_bar", `${demos.northwind.lede} :: ${demos.northwind.reasons.join(" | ")}`)
    assert.equal(demos.northwind.ownerDecision?.choice, "expand")
  })

  it("brightline is not fairly tested and records Keep", () => {
    assert.equal(demos.brightline.reading, "not_fairly_tested", `${demos.brightline.lede} :: ${demos.brightline.reasons.join(" | ")}`)
    assert.equal(demos.brightline.ownerDecision?.choice, "keep")
  })

  it("halcyon cannot tell yet and records Extend", () => {
    assert.equal(demos.halcyon.reading, "cant_tell", `${demos.halcyon.lede} :: ${demos.halcyon.reasons.join(" | ")}`)
    assert.ok(demos.halcyon.rules.includes("underpowered"), demos.halcyon.reasons.join(" | "))
    assert.equal(demos.halcyon.ownerDecision?.choice, "extend")
  })

  it("lumen is below the bar and records Cut", () => {
    assert.equal(demos.lumen.reading, "below_bar", `${demos.lumen.lede} :: ${demos.lumen.reasons.join(" | ")}`)
    assert.equal(demos.lumen.ownerDecision?.choice, "cut")
  })

  it("meridian stays open with a running reading and no owner decision", () => {
    assert.ok(demos.meridian.rules.includes("window_open"), demos.meridian.reasons.join(" | "))
    assert.equal(demos.meridian.ownerDecision, null)
    assert.ok(["cleared_bar", "below_bar", "cant_tell", "not_fairly_tested"].includes(demos.meridian.reading))
  })

  it("ended sample studies each show a different reading", () => {
    const ended = ["brightline", "halcyon", "lumen"].map((id) => demos[id].reading)
    assert.equal(new Set(ended).size, 3, ended.join(", "))
  })

  it("files the open week onto the chart", () => {
    const study = structuredClone(buildDemos().find((demo) => demo.id === "meridian"))
    assert.ok(study?.openWeek)
    study.openWeek.day = 4
    const before = weekCounts(study).post
    const index = study.openWeek.index
    const note = fileNextDay(study)
    assert.match(note, /closed the week/)
    assert.equal(weekCounts(study).post, before + 1)
    assert.equal(study.openWeek?.index, index + 1)
    assert.equal(study.openWeek?.day, 0)
    assert.equal(analyze(study).rules.includes("window_open"), true)
  })

  it("locks the northwind metric and groups before go-live and reports a range", () => {
    const study = buildDemos().find((demo) => demo.id === "northwind")
    assert.ok(study)
    const report = analyze(study)
    assert.ok(study.registeredAt && study.registeredAt.slice(0, 10) < study.design.rolloutDate)
    assert.ok(study.design.lockedAt && study.design.lockedAt.slice(0, 10) < study.design.rolloutDate)
    assert.equal(study.design.retrospective, false)
    assert.ok(weekCounts(study).pre >= 4)
    assert.ok(report.primary?.ciLow != null && report.primary.ciHigh != null)
    const post = courseOf(study).filter((row) => row.period >= study.design.rolloutDate)
    assert.ok(post.length >= study.design.plannedPostWeeks)
    assert.ok(post.every((row) => row.outcome !== "—" && row.seats !== "—" && row.checkIn !== "—"))
    const hidden = report.suppressed.join(" ")
    assert.ok(study.teams.some((team) => (team.roles ?? []).some((slot) => study.roles.find((role) => role.id === slot.roleId)?.title === "Developer Advocate")))
    assert.doesNotMatch(hidden, /Developer Advocate is hidden/)
    assert.doesNotMatch(hidden, /\b4 people\b/)
  })

  it("shows Can't tell yet for an underpowered study", () => {
    const study = buildDemos().find((demo) => demo.id === "halcyon")
    assert.ok(study)
    const report = analyze(study)
    const settled = report.reading === "cleared_bar" || report.reading === "below_bar"
    assert.equal(report.reading, "cant_tell")
    assert.equal(report.readingLabel, "Can't tell yet")
    assert.equal(readingClass(report.primary, settled), "")
  })

  it("keeps a closed week's check-in on file", () => {
    const study = structuredClone(buildDemos().find((demo) => demo.id === "meridian"))
    assert.ok(study?.openWeek)
    study.openWeek.day = 4
    study.openWeek.replies = 20
    const period = study.openWeek.period
    fileNextDay(study)
    assert.ok(study.checkIns.some((row) => row.period === period && row.replies === 20))
  })

  it("writes the same change the workbook repeats", () => {
    const northwind = buildDemos().find((demo) => demo.id === "northwind")
    assert.ok(northwind)
    const report = analyze(northwind)
    const calc = calculation(northwind).metrics.find((metric) => metric.primary)
    assert.ok(calc)
    assert.equal(calc.fit.did, report.primary?.did)
    assert.equal(calc.fit.ciLow, report.primary?.ciLow)
    assert.equal(calc.fit.ciHigh, report.primary?.ciHigh)
  })

  it("names each chain reason once across the sample studies", () => {
    const named = new Map<string, string>()
    for (const demo of buildDemos()) {
      const report = analyze(demo)
      if (report.reading === "cant_tell") {
        assert.equal(report.chain.reason, null, demo.id)
        continue
      }
      assert.ok(report.chain.reason, demo.id)
      named.set(demo.id, report.chain.reason)
    }
    assert.equal(named.get("northwind"), "chain_holds")
    assert.equal(named.get("lumen"), "outcome_gap")
    assert.equal(named.get("brightline"), "use_gap")
    assert.equal(named.get("keel"), "value_gap")
    assert.equal(analyze(buildDemos().find((demo) => demo.id === "brightline")!).ownerDecision?.choice, "keep")
    const keel = buildDemos().find((demo) => demo.id === "keel")
    const value = keel?.graph.nodes.find((node) => node.kind === "value")
    assert.equal(value?.conversion?.kind, "rate")
    if (value?.conversion?.kind === "rate") {
      assert.equal(value.conversion.owner, "VP Finance")
      assert.equal(value.conversion.source, "Finance note")
    }
  })

  it("withholds the chain reason after an amendment", () => {
    const study = structuredClone(buildDemos().find((demo) => demo.id === "northwind"))
    assert.ok(study)
    study.ownerDecision = null
    study.amendments.push({ at: "2026-09-01T00:00:00.000Z", note: "Changed the metric after lock.", what: "metrics" })
    const report = analyze(study)
    assert.equal(report.reading, "cant_tell")
    assert.equal(report.chain.reason, null)
  })

  it("writes six fixed experience items on every pulse wave", () => {
    const northwind = buildDemos().find((demo) => demo.id === "northwind")
    assert.ok(northwind)
    assert.ok(northwind.pulses.length >= 1)
    for (const wave of northwind.pulses) {
      assert.equal(wave.items.length, 6)
      assert.deepEqual(
        wave.items.map((item) => item.construct),
        ["Quality", "Effectiveness", "Cognitive load", "Autonomy", "Usefulness", "Confidence"],
      )
      assert.ok(wave.items.some((item) => item.text.includes(northwind.tool)))
    }
  })

  it("maps at least 70% of Northwind roles without a manual edit", () => {
    const northwind = buildDemos().find((demo) => demo.id === "northwind")
    assert.ok(northwind)
    const rate = northwind.roles.filter((role) => role.autoMapped).length / northwind.roles.length
    assert.ok(rate >= 0.7, `${rate} from ${northwind.roles.map((role) => `${role.title}:${role.confidence}`).join(", ")}`)
  })
})

describe("ontology and csv", () => {
  it("maps common titles and leaves weak matches for review", () => {
    const software = mapTitle("Senior Software Engineer")
    assert.ok(software && software.confidence >= 0.75)
    assert.equal(software?.code, "15-1252.00")
    assert.equal(software?.source, "ontology")
    assert.equal(mapTitle("Software Engineer")?.source, "ontology")
    assert.equal(mapTitle("Accountant")?.source, "onet")
    assert.match(ontologyVersion(), /^[0-9a-f]{7,}$/)
    const sre = mapTitle("Site Reliability Engineer")
    assert.ok(sre && sre.confidence < 0.75)
    assert.equal(sre?.source, "onet")
    assert.equal(mapTitle("Chief Happiness Officer"), null)
  })

  it("parses quotes and drops identifiers", () => {
    const table = parseCsv('title,team,headcount,email\n"Software Engineer, Staff",Platform,12,a@example.com\n')
    assert.equal(table.rows[0].title, "Software Engineer, Staff")
    assert.equal(table.rows[0].email, "a@example.com")
    const org = parseOrgCsv('title,team,headcount,email\n"Software Engineer",Platform,12,a@example.com\n')
    assert.equal(org.errors.length, 0)
    assert.equal(org.rows[0].headcount, 12)
    assert.ok(org.warnings.some((warning) => warning.includes("discarded")))
  })

  it("rejects a person-level outcome file", () => {
    const target = study()
    const result = parseOutcomeCsv("email,value\na@example.com,10\n", target)
    assert.ok(result.errors.some((error) => error.includes("team")))
  })
})

describe("baseline plan", () => {
  it("blocks go-live while a forward baseline is short", () => {
    const target = study()
    target.design.baselineMode = "forward"
    target.design.plannedBaselineWeeks = 4
    assert.equal(baselineReady(target), false)
    assert.match(baselineGap(target) ?? "", /of 4 baseline weeks/)
  })

  it("accepts past history once two weeks are on file", () => {
    const northwind = buildDemos().find((item) => item.id === "northwind")
    assert.ok(northwind)
    assert.equal(northwind.design.baselineMode, "past")
    assert.ok(weekCounts(northwind).pre >= 2)
    assert.equal(baselineReady(northwind), true)
  })
})

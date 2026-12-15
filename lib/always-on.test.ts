import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  classifyStreamWeek,
  eligibleBaselineWeeks,
  investmentUse,
  peerBenchmark,
  renewalDueSoon,
} from "./always-on"
import { DEMO_STREAM_WEEKS, buildDemoWorkspace } from "./always-on-demo"
import { addDays, mondayOf, todayISO } from "./dates"
import { blankStudy } from "./study"
import { DEMO_COMPANY, buildAppDemos, buildDemos } from "./synthetic"
import { investmentTeamIds, type BenchmarkPeer, type MetricDefinitionVersion, type StreamWeek } from "./workspace"

describe("sample portfolio and streams", () => {
  const studies = buildDemos()
  const workspace = buildDemoWorkspace(undefined, studies)
  const streamFor = (functionId: string) => workspace.streams.find((stream) => stream.functionId === functionId)!

  it("loads only demo-company studies in the app", () => {
    const loaded = buildAppDemos()
    assert.ok(loaded.length > 0)
    assert.ok(loaded.every((study) => study.company === DEMO_COMPANY))
    assert.ok(!loaded.some((study) => study.id === "northwind" || study.id === "keel"))
  })

  it("marks the workspace as sample data and keeps a company the user chose", () => {
    assert.equal(workspace.sample, true)
    assert.equal(workspace.company, DEMO_COMPANY)
    assert.equal(buildDemoWorkspace({ company: "Acme" }, studies).company, "Acme")
    assert.equal(buildDemoWorkspace({ company: "Meridian" }, studies).company, DEMO_COMPANY)
  })

  it("links only demo-company studies whose tool matches the investment", () => {
    for (const investment of workspace.investments) {
      if (!investment.studyId) continue
      const study = studies.find((item) => item.id === investment.studyId)
      assert.ok(study, investment.studyId)
      assert.equal(study.company, DEMO_COMPANY)
      assert.equal(study.tool, investment.tool)
      assert.equal(study.functionId, investment.functionId)
    }
  })

  it("agrees with the study for the same team and week", () => {
    let compared = 0
    for (const investment of workspace.investments) {
      const study = studies.find((item) => item.id === investment.studyId)
      if (!study) continue
      const stream = streamFor(study.functionId)
      const weeks = new Set(stream.weeks.map((week) => week.weekStart))
      for (const row of study.outcomes) {
        if (!weeks.has(row.period)) continue
        const week = stream.weeks.find((item) => item.weekStart === row.period && item.teamId === row.teamId && item.metricId === row.metricId)
        assert.ok(week, `${study.id} ${row.teamId} ${row.period}`)
        assert.equal(week.value, row.value)
        compared += 1
      }
      for (const row of study.usage) {
        if (!weeks.has(row.period)) continue
        const headcount: number = study.teams.find((item) => item.id === row.teamId)?.headcount ?? 0
        const share: number | undefined = stream.use.find(
          (item) => item.investmentId === investment.id && item.weekStart === row.period && item.teamId === row.teamId,
        )?.share
        assert.ok(share != null, `${study.id} use ${row.teamId} ${row.period}`)
        assert.ok(Math.abs(share - row.activeUsers / headcount) < 0.001)
      }
    }
    assert.ok(compared > 100)
  })

  it("covers every team in the function for the full window", () => {
    const lastWeek = addDays(mondayOf(todayISO()), -7)
    for (const stream of workspace.streams) {
      const team = workspace.teams.filter((item) => item.functionId === stream.functionId)
      assert.deepEqual([...stream.teamIds].sort(), team.map((item) => item.id).sort())
      const weeks = [...new Set(stream.weeks.map((week) => week.weekStart))].sort()
      assert.equal(weeks.length, DEMO_STREAM_WEEKS)
      assert.equal(weeks[weeks.length - 1], lastWeek)
    }
  })

  it("has no use before go-live and none for waiting teams", () => {
    for (const stream of workspace.streams) {
      for (const row of stream.use) {
        const investment = workspace.investments.find((item) => item.id === row.investmentId)!
        assert.ok(row.weekStart >= investment.goLiveDate, `${investment.tool} ${row.weekStart}`)
        assert.ok(investment.rolloutTeamIds.includes(row.teamId), `${investment.tool} ${row.teamId}`)
      }
    }
  })

  it("puts no team on two tools", () => {
    const seen = new Map<string, string>()
    for (const investment of workspace.investments) {
      if (investment.kind === "training") continue
      for (const id of investmentTeamIds(investment)) {
        assert.equal(seen.get(id), undefined, `${id} is on ${seen.get(id)} and ${investment.tool}`)
        seen.set(id, investment.tool)
      }
    }
  })

  it("does not repeat one series across teams", () => {
    const support = streamFor("support")
    const series = (teamId: string) =>
      support.weeks.filter((week) => week.teamId === teamId && week.metricId === "sup.resolution").map((week) => week.value).join(",")
    assert.notEqual(series("team-billing"), series("team-orders"))
    assert.notEqual(series("team-trust"), series("team-logistics"))
  })

  it("computes portfolio use from the stream", () => {
    const resolve = workspace.investments.find((item) => item.id === "inv-resolve")!
    const use = investmentUse(workspace, resolve)
    assert.ok(use.share != null && use.share > 0.3 && use.share < 0.37, String(use.share))
    const cursor = workspace.investments.find((item) => item.id === "inv-cursor")!
    const cursorUse = investmentUse(workspace, cursor)
    assert.ok(cursorUse.share != null && cursorUse.used != null)
    assert.equal(cursorUse.people, 80)
    assert.equal(cursorUse.used, Math.round(cursorUse.share * 80))
  })
})

describe("renewal alert timing", () => {
  it("flags an investment within the lead window and ignores later ones", () => {
    const today = todayISO()
    const soon = {
      id: "a",
      name: "Soon",
      tool: "Tool",
      vendor: "V",
      kind: "seats" as const,
      functionId: "engineering" as const,
      seats: 10,
      costAnnual: 1,
      renewalDate: addDays(today, 60),
      owner: "Owner",
      goLiveDate: today,
      rolloutTeamIds: [],
      waitingTeamIds: [],
      useThreshold: 0.5,
      spendYtd: 0,
      studyId: null,
      billing: { amount: 1, basis: "total" as const, period: "year" as const },
      renewsEveryMonths: 12,
      endsOn: null,
      noticeDays: null,
      autoRenews: true,
      archived: false,
    }
    const later = { ...soon, id: "b", renewalDate: addDays(today, 120) }
    assert.equal(renewalDueSoon(soon, 90, today), true)
    assert.equal(renewalDueSoon(later, 90, today), false)
  })
})

describe("stream integrity", () => {
  const defOld: MetricDefinitionVersion = {
    versionId: "eng.cycle_time@2025-01-01",
    metricId: "eng.cycle_time",
    name: "PR cycle time",
    unit: "hours",
    direction: "lower_better",
    effectiveFrom: "2025-01-01",
  }
  const defAfterStudy: MetricDefinitionVersion = {
    versionId: "eng.cycle_time@2026-06-01",
    metricId: "eng.cycle_time",
    name: "PR cycle time (revised)",
    unit: "hours",
    direction: "lower_better",
    effectiveFrom: "2026-06-01",
  }

  it("counts pre-rollout weeks under a pre-study definition as baseline", () => {
    const week: StreamWeek = {
      weekStart: "2026-04-06",
      teamId: "team-platform",
      metricId: "eng.cycle_time",
      definitionVersionId: defOld.versionId,
      value: 46,
      recordedAt: "2026-04-10T00:00:00.000Z",
    }
    assert.equal(
      classifyStreamWeek({
        week,
        definitions: [defOld, defAfterStudy],
        studyCreatedAt: "2026-05-01T12:00:00.000Z",
        rolloutDate: "2026-05-15",
      }),
      "baseline",
    )
  })

  it("marks post-rollout weeks for the retrospective withhold", () => {
    const week: StreamWeek = {
      weekStart: "2026-05-20",
      teamId: "team-platform",
      metricId: "eng.cycle_time",
      definitionVersionId: defOld.versionId,
      value: 40,
      recordedAt: "2026-05-22T00:00:00.000Z",
    }
    assert.equal(
      classifyStreamWeek({
        week,
        definitions: [defOld],
        studyCreatedAt: "2026-05-01T12:00:00.000Z",
        rolloutDate: "2026-05-15",
      }),
      "post_rollout",
    )
  })

  it("rejects a definition that only became effective after the study was created", () => {
    const week: StreamWeek = {
      weekStart: "2026-04-06",
      teamId: "team-platform",
      metricId: "eng.cycle_time",
      definitionVersionId: defAfterStudy.versionId,
      value: 46,
      recordedAt: "2026-06-02T00:00:00.000Z",
    }
    assert.equal(
      classifyStreamWeek({
        week,
        definitions: [defOld, defAfterStudy],
        studyCreatedAt: "2026-05-01T12:00:00.000Z",
        rolloutDate: "2026-05-15",
      }),
      "rejected_definition",
    )
  })

  it("splits eligible weeks on a stream", () => {
    const workspace = buildDemoWorkspace()
    const stream = workspace.streams[0]
    const result = eligibleBaselineWeeks({
      stream,
      metricId: stream.metricIds[0],
      studyCreatedAt: todayISO(),
      rolloutDate: addDays(todayISO(), 7),
    })
    assert.ok(result.baseline.length > 0)
    assert.equal(result.rejected.length, 0)
  })
})

describe("benchmark suppression", () => {
  function peers(count: number, overrides: Partial<BenchmarkPeer> = {}): BenchmarkPeer[] {
    return Array.from({ length: count }, (_, index) => ({
      id: `p-${index}`,
      demo: true as const,
      metricId: "eng.cycle_time",
      onetCode: "15-1252.00",
      companyKey: `co-${index}`,
      did: -8,
      ciLow: -10,
      ciHigh: -6,
      groupMinHeadcount: 12,
      ...overrides,
    }))
  }

  it("shows sample peers when at least 5 companies match metric and role", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Eng",
      owner: "VP",
    })
    study.primaryMetricId = "eng.cycle_time"
    study.roles = [
      {
        id: "r1",
        title: "Software Engineer",
        headcount: 40,
        onetCode: "15-1252.00",
        onetTitle: null,
        confidence: 1,
        tasks: [],
        reviewed: true,
        autoMapped: true,
        overridden: false,
        mapSource: "onet",
      },
    ]
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 40, arm: "treatment" }]
    const result = peerBenchmark(study, peers(6), 5)
    assert.equal(result.status, "ok")
    if (result.status === "ok") assert.equal(result.label, "Sample peers")
  })

  it("says not enough peers when fewer than 5 companies match", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Eng",
      owner: "VP",
    })
    study.primaryMetricId = "eng.cycle_time"
    study.roles = [
      {
        id: "r1",
        title: "Software Engineer",
        headcount: 40,
        onetCode: "15-1252.00",
        onetTitle: null,
        confidence: 1,
        tasks: [],
        reviewed: true,
        autoMapped: true,
        overridden: false,
        mapSource: "onet",
      },
    ]
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 40, arm: "treatment" }]
    const result = peerBenchmark(study, peers(3), 5)
    assert.equal(result.status, "insufficient")
  })

  it("suppresses peers when a contributing group is under the privacy floor", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Eng",
      owner: "VP",
    })
    study.primaryMetricId = "eng.cycle_time"
    study.roles = [
      {
        id: "r1",
        title: "Software Engineer",
        headcount: 40,
        onetCode: "15-1252.00",
        onetTitle: null,
        confidence: 1,
        tasks: [],
        reviewed: true,
        autoMapped: true,
        overridden: false,
        mapSource: "onet",
      },
    ]
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 40, arm: "treatment" }]
    const result = peerBenchmark(study, peers(6, { groupMinHeadcount: 3 }), 5)
    assert.equal(result.status, "insufficient")
  })

  it("does not fall back to metric-only matching", () => {
    const study = blankStudy({
      company: "Acme",
      name: "Pilot",
      functionId: "engineering",
      investmentKind: "seats",
      tool: "Cursor",
      population: "Eng",
      owner: "VP",
    })
    study.primaryMetricId = "eng.cycle_time"
    study.roles = [
      {
        id: "r1",
        title: "Software Engineer",
        headcount: 40,
        onetCode: "15-1252.00",
        onetTitle: null,
        confidence: 1,
        tasks: [],
        reviewed: true,
        autoMapped: true,
        overridden: false,
        mapSource: "onet",
      },
    ]
    study.teams = [{ id: "t1", name: "Platform", roleId: "r1", headcount: 40, arm: "treatment" }]
    const result = peerBenchmark(study, peers(6, { onetCode: "43-4051.00" }), 5)
    assert.equal(result.status, "insufficient")
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  classifyStreamWeek,
  eligibleBaselineWeeks,
  peerBenchmark,
  renewalDueSoon,
} from "./always-on"
import { buildDemoWorkspace } from "./always-on-demo"
import { addDays, todayISO } from "./dates"
import { blankStudy } from "./study"
import type { BenchmarkPeer, MetricDefinitionVersion, StreamWeek } from "./workspace"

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
      teamIds: [],
      useShare: null,
      useThreshold: 0.5,
      spendYtd: 0,
      studyId: null,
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

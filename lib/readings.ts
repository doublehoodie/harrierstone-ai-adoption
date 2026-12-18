import { createHash } from "node:crypto"
import { and, desc, eq, sql } from "drizzle-orm"
import { companies, studies, studyReadings } from "../db/schema"
import { analyze, type ChainReason, type Report } from "./analysis"
import { currentFacts } from "./data-repo"
import { applyFacts } from "./facts"
import { normalizeStudy } from "./normalize-study"
import type { Db, Tx } from "./repo"
import type { Reading, Study } from "./types"

/** One line of a study's history: what the reading was, from when, and under which method. */
export interface StoredReading {
  id: number
  recordedAt: string
  methodVersion: string
  reading: Reading
  chainReason: ChainReason | null
  final: boolean
  metric: string | null
  unit: string | null
  change: number | null
  rangeLow: number | null
  rangeHigh: number | null
  bar: number | null
  weeksBefore: number
  weeksAfter: number
}

/** A fingerprint of what the analysis reads. Row order, names and the canvas layout don't change it. */
export function inputHash(study: Study): string {
  const rows = (list: object[]) => list.map((row) => JSON.stringify(row)).sort()
  const input = {
    outcomes: rows(study.outcomes.map(({ period, teamId, metricId, value, n }) => ({ period, teamId, metricId, value, n }))),
    usage: rows(
      study.usage.map(({ period, teamId, activeUsers, sessionsPerUser, breadth, seatCost, tokenCost }) => ({ period, teamId, activeUsers, sessionsPerUser, breadth, seatCost, tokenCost })),
    ),
    agents: rows(study.agents.map(({ period, teamId, units, spend, metricId }) => ({ period, teamId, units, spend, metricId }))),
    teams: rows(study.teams.map(({ id, arm, headcount }) => ({ id, arm, headcount }))),
    metrics: rows(study.metrics.map(({ id, direction, unit, perPerson, costDenominator, addedAfterGoLive }) => ({ id, direction, unit, perPerson, costDenominator, addedAfterGoLive: Boolean(addedAfterGoLive) }))),
    primary: study.primaryMetricId,
    design: study.design,
    metricsLocked: study.metricsLocked,
    amendments: study.amendments.length,
    threshold: study.useThreshold,
    floor: study.privacyFloor,
    otherSpend: study.otherSpend,
    endedEarlyAt: study.endedEarlyAt ?? null,
    conversions: rows(study.graph.nodes.filter((node) => node.kind === "value").map((node) => ({ metricId: node.metricId, conversion: node.conversion }))),
  }
  return createHash("sha256").update(JSON.stringify(input)).digest("hex")
}

function published(report: Report) {
  const primary = report.primary
  return {
    methodVersion: report.methodVersion,
    reading: report.reading,
    chainReason: report.chain.reason,
    final: report.final,
    metric: primary?.name ?? null,
    unit: primary?.unit ?? null,
    change: primary?.did ?? null,
    rangeLow: primary?.ciLow ?? null,
    rangeHigh: primary?.ciHigh ?? null,
    bar: report.bar,
    weeksBefore: primary?.weeksPre ?? 0,
    weeksAfter: primary?.weeksPost ?? 0,
  }
}

function same(a: string | number | boolean | null, b: string | number | boolean | null): boolean {
  // Adding the same rows in another order can move the last digits.
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
  return a === b
}

/**
 * Stores the reading when it differs from the last one stored, and returns whether it did.
 * Runs on the admin connection: callers check that the request may see the study. Skips studies that aren't live.
 */
export async function recordReading(db: Db, companyId: string, study: Study, report: Report = analyze(study)): Promise<boolean> {
  if (study.demo || !study.design.locked) return false
  const next = published(report)
  return db.transaction(async (tx) => {
    // One writer per study at a time, so an open page and the daily job can't store the same change twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`reading:${study.id}`}))`)
    const [last] = await tx
      .select()
      .from(studyReadings)
      .where(and(eq(studyReadings.companyId, companyId), eq(studyReadings.studyId, study.id)))
      .orderBy(desc(studyReadings.id))
      .limit(1)
    if (last && (Object.keys(next) as (keyof typeof next)[]).every((key) => same(last[key], next[key]))) return false
    await tx.insert(studyReadings).values({ companyId, studyId: study.id, inputHash: inputHash(study), ...next })
    return true
  })
}

/** A study's stored readings, newest first. Row-level security limits it to the member's companies. */
export async function readingHistory(tx: Tx, companyId: string, studyId: string, limit = 50): Promise<StoredReading[]> {
  const rows = await tx
    .select()
    .from(studyReadings)
    .where(and(eq(studyReadings.companyId, companyId), eq(studyReadings.studyId, studyId)))
    .orderBy(desc(studyReadings.id))
    .limit(limit)
  return rows.map(({ companyId: _company, studyId: _study, inputHash: _hash, recordedAt, reading, chainReason, ...row }) => ({
    ...row,
    recordedAt: recordedAt.toISOString(),
    reading: reading as Reading,
    chainReason: chainReason as ChainReason | null,
  }))
}

/** The daily refresh. One study that fails is logged and doesn't stop the rest. Returns how many were stored. */
export async function refreshReadings(db: Db, companyIds: string[], deadline = Infinity): Promise<number> {
  let stored = 0
  for (const companyId of companyIds) {
    if (Date.now() > deadline) break
    const [company] = await db.select({ name: companies.name, isSample: companies.isSample }).from(companies).where(eq(companies.id, companyId))
    if (!company || company.isSample) continue
    const rows = await db.select({ doc: studies.doc }).from(studies).where(eq(studies.companyId, companyId))
    const live = rows.map((row) => row.doc as Study).filter((study) => study.design?.locked)
    if (live.length === 0) continue
    const facts = await currentFacts(db as unknown as Tx, companyId)
    for (const doc of live) {
      if (Date.now() > deadline) break
      try {
        if (await recordReading(db, companyId, applyFacts(normalizeStudy(doc, company.name), facts))) stored++
      } catch (error) {
        console.error("Reading not stored", doc.id, error)
      }
    }
  }
  return stored
}

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { studyReadings } from "../db/schema"
import { analyze } from "./analysis"
import { refreshGraph } from "./chain"
import { weeksFrom } from "./dates"
import { inputHash, readingHistory, recordReading, refreshReadings } from "./readings"
import { SAMPLE_COMPANY_ID, createCompany, runAs, writeStudy, type Db } from "./repo"
import { blankStudy } from "./study"
import type { Study } from "./types"
import { defaultWorkspace } from "./workspace"

const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(
      current_setting('request.jwt.claim.sub', true),
      (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
    ), '')::uuid
  $$;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`
const OWNER = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"
const PRE = weeksFrom("2026-06-22", 4)
const POST = weeksFrom("2026-08-17", 8)

function study(id: string, postWeeks: number): Study {
  const out = blankStudy({ company: "Acme", name: "Pilot", functionId: "engineering", investmentKind: "seats", tool: "Tool", population: "Engineers", owner: "Dana", rolloutDate: "2026-08-17" })
  out.id = id
  out.metrics = [{ id: "hours", name: "Hours", description: "", direction: "lower_better", unit: "hours", sourceHint: "", custom: true, perPerson: false, costDenominator: false, costUnit: "task" }]
  out.primaryMetricId = "hours"
  out.metricsLocked = true
  out.design = { ...out.design, locked: true, lockedAt: "2026-08-01", plannedPostWeeks: 8, practicalEffectPct: 0.1 }
  out.teams = [
    { id: "a", name: "A", roleId: "r", headcount: 20, arm: "treatment" },
    { id: "b", name: "B", roleId: "r", headcount: 20, arm: "control" },
  ]
  for (const period of [...PRE, ...POST.slice(0, postWeeks)]) {
    out.outcomes.push({ period, teamId: "a", metricId: "hours", value: period < "2026-08-17" ? 10 : 6, n: 20 }, { period, teamId: "b", metricId: "hours", value: 10, n: 20 })
  }
  refreshGraph(out)
  return out
}

describe("stored readings", () => {
  const client = new PGlite()
  const db = drizzle(client) as unknown as Db
  let company = ""
  let elsewhere = ""

  before(async () => {
    await client.exec(SHIM)
    await migrate(drizzle(client), { migrationsFolder: "db/migrations" })
    await client.exec(`insert into auth.users (id, email) values ('${OWNER}', 'dana@acme.test'), ('${OTHER}', 'kim@other.test')`)
    company = await createCompany(db, { name: "Acme", ownerUserId: OWNER, workspace: defaultWorkspace() })
    elsewhere = await createCompany(db, { name: "Other", ownerUserId: OTHER, workspace: defaultWorkspace() })
    await runAs(db, { userId: OWNER }, (tx) => writeStudy(tx, company, study("s1", 4)))
  })
  after(() => client.close())

  const history = (userId: string, companyId = company) => runAs(db, { userId }, (tx) => readingHistory(tx, companyId, "s1"))

  it("adds a row only when the published result changes", async () => {
    assert.equal(await recordReading(db, company, study("s1", 4)), true)
    assert.equal(await recordReading(db, company, study("s1", 4)), false)
    const shuffled = study("s1", 4)
    shuffled.outcomes.reverse()
    assert.equal(await recordReading(db, company, shuffled), false)
    assert.equal(await recordReading(db, company, study("s1", 8)), true)
    const rows = await history(OWNER)
    assert.deepEqual(rows.map((row) => [row.reading, row.final, row.weeksAfter, row.change]), [["cleared_bar", true, 8, -4], ["cleared_bar", false, 4, -4]])
  })

  it("adds a row when the method version changes", async () => {
    const target = study("s1", 8)
    assert.equal(await recordReading(db, company, target, { ...analyze(target), methodVersion: "next" }), true)
    assert.equal(await recordReading(db, company, target), true)
  })

  it("stores one row when a page and the daily job run together", async () => {
    const target = study("s1", 6)
    const stored = await Promise.all([recordReading(db, company, target), recordReading(db, company, target), recordReading(db, company, target)])
    assert.equal(stored.filter(Boolean).length, 1)
  })

  it("skips drafts and sample studies", async () => {
    const draft = study("s1", 8)
    draft.design.locked = false
    assert.equal(await recordReading(db, company, draft), false)
    assert.equal(await recordReading(db, SAMPLE_COMPANY_ID, { ...study("s1", 8), demo: true }), false)
  })

  it("refreshes live studies in the daily job, then finds nothing new", async () => {
    assert.equal(await refreshReadings(db, [company, elsewhere]), 1)
    assert.equal(await refreshReadings(db, [company, elsewhere]), 0)
    assert.equal(await refreshReadings(db, [company], Date.now() - 1), 0)
  })

  it("is readable by the company's members only, and nobody can edit it", async () => {
    assert.ok((await history(OWNER)).length > 0)
    assert.equal((await history(OTHER)).length, 0)
    const refused = (error: unknown) => /permission denied/.test(String((error as { cause?: unknown }).cause ?? error))
    await assert.rejects(runAs(db, { userId: null }, (tx) => readingHistory(tx, company, "s1")), refused)
    for (const change of [
      sql`update study_readings set reading = 'below_bar'`,
      sql`delete from study_readings`,
      sql`insert into study_readings (company_id, study_id, method_version, reading, final, weeks_before, weeks_after, input_hash) values (${company}, 's1', '9', 'cleared_bar', true, 1, 1, 'x')`,
    ]) {
      await assert.rejects(runAs(db, { userId: OWNER }, (tx) => tx.execute(change)), refused)
    }
  })

  it("goes with the study when the study is deleted", async () => {
    await runAs(db, { userId: OWNER }, (tx) => tx.execute(sql`delete from studies where id = 's1'`))
    assert.equal((await db.select().from(studyReadings)).length, 0)
  })

  it("fingerprints the data, not the names or the order", () => {
    const base = study("s1", 8)
    const renamed = study("s1", 8)
    renamed.name = "Renamed"
    renamed.teams[0].name = "Renamed"
    renamed.outcomes.reverse()
    assert.equal(inputHash(renamed), inputHash(base))
    renamed.outcomes[0].value += 1
    assert.notEqual(inputHash(renamed), inputHash(base))
  })
})

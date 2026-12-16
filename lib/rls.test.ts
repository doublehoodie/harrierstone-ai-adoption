import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { sql } from "drizzle-orm"
import { memberships, studies, workspaces } from "../db/schema"
import {
  SAMPLE_COMPANY_ID,
  addAssistantTokens,
  assistantTokens,
  calendarWorkspace,
  createCompany,
  deleteStudyRow,
  memberCompanies,
  readStudies,
  readStudy,
  readWorkspace,
  runAs,
  seedSample,
  writeStudy,
  writeWorkspace,
  type Db,
} from "./repo"
import { blankStudy } from "./study"
import type { Study } from "./types"
import { defaultWorkspace } from "./workspace"

/*
 * Runs the real migrations on PGlite (Postgres in this process). The few Supabase pieces the
 * migrations expect are created first: the anon and authenticated roles and auth.uid(), defined
 * the way Supabase defines it.
 */
const SUPABASE_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(
      current_setting('request.jwt.claim.sub', true),
      (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
    ), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`

const USER_A = "11111111-1111-4111-8111-111111111111"
const USER_B = "22222222-2222-4222-8222-222222222222"
const STRANGER = "33333333-3333-4333-8333-333333333333"

function study(id: string, name: string): Study {
  const base = blankStudy({ company: "Test", name, functionId: "engineering", investmentKind: "seats", tool: "Cursor", population: "Everyone", owner: "Owner" })
  return { ...base, id }
}

let client: PGlite
let db: Db
let companyA = ""
let companyB = ""

before(async () => {
  client = new PGlite()
  await client.exec(SUPABASE_SHIM)
  db = drizzle(client) as unknown as Db
  await migrate(drizzle(client), { migrationsFolder: "db/migrations" })
  const sampleWorkspace = { ...defaultWorkspace(), company: "Sample company", sample: true }
  await seedSample(db, [{ ...study("meridian", "Sample study"), demo: true }], sampleWorkspace, "Sample company")
  companyA = await createCompany(db, { name: "Company A", ownerUserId: USER_A, workspace: { ...defaultWorkspace(), company: "Company A" } })
  companyB = await createCompany(db, { name: "Company B", ownerUserId: USER_B, workspace: { ...defaultWorkspace(), company: "Company B" } })
  await runAs(db, { userId: USER_A }, (tx) => writeStudy(tx, companyA, study("a-study", "A's study")))
  await runAs(db, { userId: USER_B }, (tx) => writeStudy(tx, companyB, study("b-study", "B's study")))
})

after(async () => {
  await client.close()
})

describe("company isolation (row-level security)", () => {
  it("company A cannot read company B's studies or workspace", async () => {
    await runAs(db, { userId: USER_A }, async (tx) => {
      assert.deepEqual(await readStudies(tx, companyB), [])
      assert.equal(await readStudy(tx, companyB, "b-study"), null)
      assert.equal(await readWorkspace(tx, companyB), null)
      const all = await tx.select({ id: studies.id }).from(studies)
      assert.deepEqual(all.map((row) => row.id).sort(), ["a-study", "meridian"])
    })
    await runAs(db, { userId: USER_B }, async (tx) => {
      assert.deepEqual(await readStudies(tx, companyA), [])
      assert.deepEqual((await readStudies(tx, companyB)).map((item) => item.id), ["b-study"])
    })
  })

  it("lists only the companies a user belongs to, never the sample", async () => {
    const mine = await runAs(db, { userId: USER_A }, (tx) => memberCompanies(tx))
    assert.deepEqual(mine.map((row) => row.id), [companyA])
    const stranger = await runAs(db, { userId: STRANGER }, (tx) => memberCompanies(tx))
    assert.deepEqual(stranger, [])
  })

  it("company A cannot change or delete company B's studies", async () => {
    await runAs(db, { userId: USER_A }, async (tx) => {
      await tx.update(studies).set({ name: "Taken" }).where(sql`${studies.id} = 'b-study'`)
      await deleteStudyRow(tx, companyB, "b-study")
    })
    const still = await runAs(db, { userId: USER_B }, (tx) => readStudy(tx, companyB, "b-study"))
    assert.equal(still?.name, "B's study")
  })

  it("company A cannot add a study or workspace to company B", async () => {
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => writeStudy(tx, companyB, study("planted", "Planted"))))
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => writeWorkspace(tx, companyB, { ...defaultWorkspace(), company: "Taken" })),
    )
    const workspace = await runAs(db, { userId: USER_B }, (tx) => readWorkspace(tx, companyB))
    assert.equal(workspace?.company, "Company B")
  })

  it("cannot move a study into another company", async () => {
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => tx.update(studies).set({ companyId: companyB }).where(sql`${studies.id} = 'a-study'`)),
    )
  })

  it("a member saves and reads their own company", async () => {
    await runAs(db, { userId: USER_A }, async (tx) => {
      const current = await readStudy(tx, companyA, "a-study")
      assert.ok(current)
      await writeStudy(tx, companyA, { ...current, name: "A's study, renamed" })
      await writeWorkspace(tx, companyA, { ...defaultWorkspace(), company: "Company A", privacyFloor: 8 })
    })
    const [saved, workspace] = await runAs(db, { userId: USER_A }, (tx) => Promise.all([readStudy(tx, companyA, "a-study"), readWorkspace(tx, companyA)]))
    assert.equal(saved?.name, "A's study, renamed")
    assert.equal(workspace?.privacyFloor, 8)
  })
})

describe("the Sample company", () => {
  it("is readable by a visitor and by any signed-in user", async () => {
    const visitor = await runAs(db, { userId: null }, (tx) => readStudies(tx, SAMPLE_COMPANY_ID))
    assert.deepEqual(visitor.map((item) => item.id), ["meridian"])
    const member = await runAs(db, { userId: USER_A }, (tx) => readWorkspace(tx, SAMPLE_COMPANY_ID))
    assert.equal(member?.company, "Sample company")
  })

  it("a visitor sees nothing but the sample", async () => {
    await runAs(db, { userId: null }, async (tx) => {
      const all = await tx.select({ id: studies.id }).from(studies)
      assert.deepEqual(all.map((row) => row.id), ["meridian"])
      const spaces = await tx.select({ id: workspaces.companyId }).from(workspaces)
      assert.deepEqual(spaces.map((row) => row.id), [SAMPLE_COMPANY_ID])
      const members = await tx.select({ id: memberships.userId }).from(memberships)
      assert.deepEqual(members, [])
    })
  })

  it("nobody can write to it through a request", async () => {
    await assert.rejects(runAs(db, { userId: null }, (tx) => writeStudy(tx, SAMPLE_COMPANY_ID, study("x", "X"))))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => writeStudy(tx, SAMPLE_COMPANY_ID, study("x", "X"))))
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => writeWorkspace(tx, SAMPLE_COMPANY_ID, { ...defaultWorkspace(), company: "Taken" })),
    )
    await runAs(db, { userId: USER_A }, async (tx) => {
      await tx.update(studies).set({ name: "Taken" }).where(sql`${studies.id} = 'meridian'`)
      await deleteStudyRow(tx, SAMPLE_COMPANY_ID, "meridian")
    })
    const sample = await runAs(db, { userId: null }, (tx) => readStudy(tx, SAMPLE_COMPANY_ID, "meridian"))
    assert.equal(sample?.name, "Sample study")
  })

  it("the admin reseed replaces it", async () => {
    await seedSample(db, [{ ...study("lumen", "Fresh sample"), demo: true }], { ...defaultWorkspace(), company: "Sample company" }, "Sample company")
    const after = await runAs(db, { userId: null }, (tx) => readStudies(tx, SAMPLE_COMPANY_ID))
    assert.deepEqual(after.map((item) => item.id), ["lumen"])
  })
})

describe("guarded functions", () => {
  it("finds a calendar feed only by its exact token", async () => {
    const token = "t".repeat(40)
    await runAs(db, { userId: USER_A }, (tx) => writeWorkspace(tx, companyA, { ...defaultWorkspace(), company: "Company A", calendarToken: token }))
    const found = await runAs(db, { userId: null }, (tx) => calendarWorkspace(tx, token))
    assert.equal(found?.company, "Company A")
    assert.equal(await runAs(db, { userId: null }, (tx) => calendarWorkspace(tx, "t".repeat(39))), null)
    assert.equal(await runAs(db, { userId: null }, (tx) => calendarWorkspace(tx, "short")), null)
  })

  it("counts assistant tokens per actor, and refuses a company the request cannot read", async () => {
    const guest = await runAs(db, { userId: null }, async (tx) => {
      await addAssistantTokens(tx, SAMPLE_COMPANY_ID, "guest-1", 300)
      return addAssistantTokens(tx, SAMPLE_COMPANY_ID, "guest-1", 200)
    })
    assert.equal(guest, 500)
    assert.equal(await runAs(db, { userId: null }, (tx) => assistantTokens(tx, SAMPLE_COMPANY_ID, "guest-2")), 0)
    await assert.rejects(runAs(db, { userId: null }, (tx) => addAssistantTokens(tx, companyA, "guest-1", 10)))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => addAssistantTokens(tx, companyA, "company", 10)))
    assert.equal(await runAs(db, { userId: USER_B }, (tx) => assistantTokens(tx, companyA, "company")), 0)
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => addAssistantTokens(tx, companyA, "company", 10)), 10)
  })
})

import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { fakeHttp } from "./connector/fake-http"
import { after, before, describe, it } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { sql } from "drizzle-orm"
import { auditLog, companies, companyAccounts, connectionInvites, connectionSecrets, connections, deletedCompanies, dropLinks, invitations, memberships, studies, syncRuns, uploads, weeklyFacts, workspaces } from "../db/schema"
import { ConnectorError, type Http } from "./connector/http"
import { redeemInvite } from "./connector/redeem"
import { open as openSealed } from "./connector/secret-box"
import { createInvite, disconnect, dueConnections, liveConnections, openInvites, recentSyncRuns } from "./connector/store"
import { connectWithKey, syncAsFarAsTime, syncConnection, type SyncDeps } from "./connector/sync"
import { DROPS_PER_DAY, createDropLink, listDropLinks, receiveDrop, revokeDropLink, type DropFiles } from "./drop"
import { hashInviteToken } from "./invite-token"
import { cronAuthorized, expireOriginals } from "./retention"
import { currentFacts, currentFactsWithFiles, listUploads, markRolledBack, readMapping, saveMapping, saveUpload, type NewUpload } from "./data-repo"
import { adminCompanies, adminCompany, saveCompanyAccount, setCompanyPaused, staffDeleteCompany, staffRevokeInvitation, totalsOf } from "./admin"
import {
  SAMPLE_COMPANY_ID,
  acceptInvitation,
  addAssistantTokens,
  companyMembers,
  createInvitation,
  databaseMessage,
  deleteCompany,
  invitationPreview,
  openInvitations,
  readAudit,
  recordAudit,
  recordSignIn,
  removeMember,
  renameCompany,
  revokeInvitation,
  setMemberRole,
  assistantTokens,
  calendarWorkspace,
  createCompany,
  deleteStudyRow,
  memberCompanies,
  readStudies,
  readStudy,
  readWorkspace,
  pausedCompanyNames,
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
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  -- As on Supabase: every new table in public is granted to anon and authenticated, so migrations must revoke.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`

const USER_A = "11111111-1111-4111-8111-111111111111"
const USER_B = "22222222-2222-4222-8222-222222222222"
const STRANGER = "33333333-3333-4333-8333-333333333333"
const LEAD = "44444444-4444-4444-8444-444444444444"
const FINANCE = "55555555-5555-4555-8555-555555555555"
const VIEWER = "66666666-6666-4666-8666-666666666666"
const EMAIL: Record<string, string> = {
  [USER_A]: "a@one.test",
  [USER_B]: "b@two.test",
  [STRANGER]: "stranger@nowhere.test",
  [LEAD]: "lead@one.test",
  [FINANCE]: "finance@one.test",
  [VIEWER]: "viewer@one.test",
}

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
  for (const [id, email] of Object.entries(EMAIL)) await client.query("insert into auth.users (id, email) values ($1, $2)", [id, email])
  db = drizzle(client) as unknown as Db
  await migrate(drizzle(client), { migrationsFolder: "db/migrations" })
  const sampleWorkspace = { ...defaultWorkspace(), company: "Sample company", sample: true }
  await seedSample(db, [{ ...study("meridian", "Sample study"), demo: true }], sampleWorkspace, "Sample company")
  companyA = await createCompany(db, { name: "Company A", ownerUserId: USER_A, workspace: { ...defaultWorkspace(), company: "Company A" } })
  companyB = await createCompany(db, { name: "Company B", ownerUserId: USER_B, workspace: { ...defaultWorkspace(), company: "Company B" } })
  await runAs(db, { userId: USER_A }, (tx) => writeStudy(tx, companyA, study("a-study", "A's study")))
  await runAs(db, { userId: USER_B }, (tx) => writeStudy(tx, companyB, study("b-study", "B's study")))
  await db.insert(memberships).values([
    { companyId: companyA, userId: LEAD, role: "study_lead" },
    { companyId: companyA, userId: FINANCE, role: "finance_approver" },
    { companyId: companyA, userId: VIEWER, role: "viewer" },
  ])
})

function hash(label: string): string {
  return label.padEnd(64, "0")
}

async function invite(by: string, companyId: string, email: string, role: "owner" | "study_lead" | "finance_approver" | "viewer", label: string, expiresAt = new Date(Date.now() + 86400000)) {
  return runAs(db, { userId: by }, (tx) => createInvitation(tx, { companyId, email, role, tokenHash: hash(label), invitedBy: by, invitedByEmail: EMAIL[by], expiresAt }))
}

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

describe("roles", () => {
  it("study leads write studies; finance approvers update them but cannot add or delete; viewers write nothing", async () => {
    await runAs(db, { userId: LEAD }, (tx) => writeStudy(tx, companyA, study("lead-study", "Lead's study")))
    const current = await runAs(db, { userId: FINANCE }, (tx) => readStudy(tx, companyA, "lead-study"))
    assert.ok(current)
    await runAs(db, { userId: FINANCE }, (tx) => writeStudy(tx, companyA, { ...current, name: "Rate approved" }))
    await assert.rejects(runAs(db, { userId: FINANCE }, (tx) => writeStudy(tx, companyA, study("finance-study", "No"))))
    await runAs(db, { userId: FINANCE }, (tx) => deleteStudyRow(tx, companyA, "lead-study"))
    await assert.rejects(runAs(db, { userId: VIEWER }, (tx) => writeStudy(tx, companyA, study("viewer-study", "No"))))
    await runAs(db, { userId: VIEWER }, async (tx) => {
      await tx.update(studies).set({ name: "Viewer edit" }).where(sql`${studies.id} = 'lead-study'`)
      await deleteStudyRow(tx, companyA, "lead-study")
    })
    const after = await runAs(db, { userId: VIEWER }, (tx) => readStudy(tx, companyA, "lead-study"))
    assert.equal(after?.name, "Rate approved")
    await runAs(db, { userId: LEAD }, (tx) => deleteStudyRow(tx, companyA, "lead-study"))
    assert.equal(await runAs(db, { userId: LEAD }, (tx) => readStudy(tx, companyA, "lead-study")), null)
  })

  it("owners, study leads and finance approvers save the workspace; viewers cannot", async () => {
    for (const user of [LEAD, FINANCE]) {
      await runAs(db, { userId: user }, (tx) => writeWorkspace(tx, companyA, { ...defaultWorkspace(), company: "Company A" }))
    }
    await assert.rejects(runAs(db, { userId: VIEWER }, (tx) => writeWorkspace(tx, companyA, { ...defaultWorkspace(), company: "Viewer" })))
  })

  it("only owners rename the company, and nobody can make it a sample", async () => {
    await runAs(db, { userId: LEAD }, (tx) => renameCompany(tx, companyA, "Lead's name"))
    await runAs(db, { userId: USER_A }, (tx) => renameCompany(tx, companyA, "Company A Inc"))
    const [row] = await db.select({ name: companies.name }).from(companies).where(sql`${companies.id} = ${companyA}`)
    assert.equal(row.name, "Company A Inc")
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(companies).set({ isSample: true }).where(sql`${companies.id} = ${companyA}`)))
  })

  it("every member sees who is in their company; outsiders see nobody", async () => {
    const seen = await runAs(db, { userId: VIEWER }, (tx) => companyMembers(tx, companyA))
    assert.deepEqual(seen.map((member) => `${member.email}:${member.role}`).sort(), [
      "a@one.test:owner",
      "finance@one.test:finance_approver",
      "lead@one.test:study_lead",
      "viewer@one.test:viewer",
    ])
    assert.deepEqual(await runAs(db, { userId: USER_B }, (tx) => companyMembers(tx, companyA)), [])
  })

  it("only owners change roles or remove people", async () => {
    await assert.rejects(runAs(db, { userId: LEAD }, (tx) => setMemberRole(tx, companyA, VIEWER, "owner")))
    await assert.rejects(runAs(db, { userId: LEAD }, (tx) => removeMember(tx, companyA, VIEWER)))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => setMemberRole(tx, companyA, VIEWER, "owner")))
  })

  it("has no cap on owners, and always keeps at least one", async () => {
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => setMemberRole(tx, companyA, USER_A, "viewer")), (error) => databaseMessage(error) === "A company needs at least one owner.")
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => removeMember(tx, companyA, USER_A)))
    for (const user of [LEAD, FINANCE, VIEWER]) await runAs(db, { userId: USER_A }, (tx) => setMemberRole(tx, companyA, user, "owner"))
    const owners = (await runAs(db, { userId: USER_A }, (tx) => companyMembers(tx, companyA))).filter((member) => member.role === "owner")
    assert.equal(owners.length, 4)
    await runAs(db, { userId: USER_A }, (tx) => setMemberRole(tx, companyA, USER_A, "viewer"))
    await runAs(db, { userId: LEAD }, (tx) => setMemberRole(tx, companyA, USER_A, "owner"))
    await runAs(db, { userId: USER_A }, async (tx) => {
      await setMemberRole(tx, companyA, LEAD, "study_lead")
      await setMemberRole(tx, companyA, FINANCE, "finance_approver")
      await setMemberRole(tx, companyA, VIEWER, "viewer")
    })
    const log = await runAs(db, { userId: USER_A }, (tx) => readAudit(tx, companyA))
    assert.ok(log.some((entry) => entry.action === "member.role_changed" && entry.target === "lead@one.test" && entry.detail.to === "owner"))
  })
})

describe("invitations", () => {
  it("only owners send and see invitations", async () => {
    await invite(USER_A, companyA, "New@One.test", "viewer", "a1")
    await assert.rejects(invite(LEAD, companyA, "x@one.test", "viewer", "a2"))
    await assert.rejects(invite(USER_B, companyA, "x@one.test", "viewer", "a3"))
    const open = await runAs(db, { userId: USER_A }, (tx) => openInvitations(tx, companyA))
    assert.deepEqual(open.map((item) => `${item.email}:${item.role}`), ["new@one.test:viewer"])
    assert.deepEqual(await runAs(db, { userId: LEAD }, (tx) => openInvitations(tx, companyA)), [])
  })

  it("joins the company with the invited role when the email matches, once", async () => {
    await invite(USER_A, companyA, "stranger@nowhere.test", "finance_approver", "b1")
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => acceptInvitation(tx, hash("b1"))), (error) => databaseMessage(error) === "This invitation was sent to a different email address.")
    const joined = await runAs(db, { userId: STRANGER }, (tx) => acceptInvitation(tx, hash("b1")))
    assert.equal(joined, companyA)
    const mine = await runAs(db, { userId: STRANGER }, (tx) => memberCompanies(tx))
    assert.deepEqual(mine.map((row) => `${row.name}:${row.role}`), ["Company A Inc:finance_approver"])
    assert.equal(await runAs(db, { userId: STRANGER }, (tx) => acceptInvitation(tx, hash("b1"))), companyA)
    await runAs(db, { userId: USER_A }, (tx) => removeMember(tx, companyA, STRANGER))
    assert.deepEqual(await runAs(db, { userId: STRANGER }, (tx) => memberCompanies(tx)), [])
  })

  it("refuses expired, cancelled and unknown invitations, and visitors", async () => {
    await invite(USER_A, companyA, "stranger@nowhere.test", "viewer", "c1", new Date(Date.now() - 1000))
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => acceptInvitation(tx, hash("c1"))))
    const id = (await invite(USER_A, companyA, "stranger@nowhere.test", "viewer", "c2"))
    assert.ok(await runAs(db, { userId: USER_A }, (tx) => revokeInvitation(tx, companyA, id)))
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => acceptInvitation(tx, hash("c2"))))
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => acceptInvitation(tx, hash("nope"))))
    await assert.rejects(runAs(db, { userId: null }, (tx) => acceptInvitation(tx, hash("a1"))))
  })

  it("shows what a link is for, to anyone holding it", async () => {
    const preview = await runAs(db, { userId: null }, (tx) => invitationPreview(tx, hash("a1")))
    assert.deepEqual(preview, { companyName: "Company A Inc", role: "viewer", email: "new@one.test", state: "open" })
    assert.equal((await runAs(db, { userId: null }, (tx) => invitationPreview(tx, hash("b1"))))?.state, "accepted")
    assert.equal(await runAs(db, { userId: null }, (tx) => invitationPreview(tx, hash("missing"))), null)
  })

  it("an owner cannot change who an invitation is for", async () => {
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(invitations).set({ email: "else@one.test" }).where(sql`${invitations.tokenHash} = ${hash("a1")}`)))
  })
})

describe("audit log", () => {
  it("members append entries as themselves; owners read them; nobody edits or deletes them", async () => {
    await runAs(db, { userId: LEAD }, (tx) => recordAudit(tx, companyA, "design.locked", "Lead's study", { weeks: 8 }))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => recordAudit(tx, companyA, "design.locked", "x")))
    await assert.rejects(runAs(db, { userId: LEAD }, (tx) => recordAudit(tx, companyA, "Not An Action", "x")))
    await runAs(db, { userId: LEAD }, (tx) => recordSignIn(tx, "email"))
    const log = await runAs(db, { userId: USER_A }, (tx) => readAudit(tx, companyA))
    const locked = log.find((entry) => entry.action === "design.locked")
    assert.equal(locked?.actorEmail, "lead@one.test")
    assert.ok(log.some((entry) => entry.action === "auth.sign_in" && entry.actorEmail === "lead@one.test"))
    assert.deepEqual(await runAs(db, { userId: LEAD }, (tx) => readAudit(tx, companyA)), [])
    assert.deepEqual(await runAs(db, { userId: USER_B }, (tx) => readAudit(tx, companyA)), [])
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(auditLog).set({ action: "x.y" })))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.delete(auditLog)))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.insert(auditLog).values({ companyId: companyA, action: "fake.entry" })))
  })
})

describe("deleting a company", () => {
  it("needs an owner and the exact name, removes everything, and keeps a record", async () => {
    const doomed = await createCompany(db, { name: "Doomed Co", ownerUserId: USER_B, workspace: { ...defaultWorkspace(), company: "Doomed Co" } })
    await db.insert(memberships).values({ companyId: doomed, userId: LEAD, role: "viewer" })
    await runAs(db, { userId: USER_B }, async (tx) => {
      await writeStudy(tx, doomed, study("doomed-study", "Doomed"))
      await recordAudit(tx, doomed, "export.company", "Doomed Co")
    })
    await invite(USER_B, doomed, "someone@doomed.test", "viewer", "d1")
    await assert.rejects(runAs(db, { userId: LEAD }, (tx) => deleteCompany(tx, doomed, "Doomed Co")))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => deleteCompany(tx, doomed, "Doomed")))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => deleteCompany(tx, SAMPLE_COMPANY_ID, "Sample company")))
    await runAs(db, { userId: USER_B }, (tx) => deleteCompany(tx, doomed, " Doomed Co "))
    for (const table of [studies, workspaces, invitations, auditLog, memberships]) {
      const rows = await db.select().from(table).where(sql`${table.companyId} = ${doomed}`)
      assert.equal(rows.length, 0)
    }
    const [record] = await db.select().from(deletedCompanies).where(sql`${deletedCompanies.companyId} = ${doomed}`)
    assert.equal(record.name, "Doomed Co")
    assert.equal(record.deletedByEmail, "b@two.test")
    assert.ok(await runAs(db, { userId: USER_B }, (tx) => readStudy(tx, companyB, "b-study")))
  })
})

describe("staff: pausing a company", () => {
  let paused = ""

  before(async () => {
    paused = await createCompany(db, { name: "Paused Co", ownerUserId: STRANGER, workspace: { ...defaultWorkspace(), company: "Paused Co" } })
    await runAs(db, { userId: STRANGER }, (tx) => writeStudy(tx, paused, study("p-study", "P's study")))
  })

  it("hides the company and everything in it from its own members", async () => {
    assert.equal(await setCompanyPaused(db, paused, true, "staff@harrierstone.test"), true)
    const mine = await runAs(db, { userId: STRANGER }, (tx) => memberCompanies(tx))
    assert.deepEqual(mine.map((item) => item.name), [])
    assert.deepEqual(await runAs(db, { userId: STRANGER }, (tx) => readStudies(tx, paused)), [])
    assert.equal(await runAs(db, { userId: STRANGER }, (tx) => readWorkspace(tx, paused)), null)
    assert.deepEqual(await runAs(db, { userId: STRANGER }, (tx) => pausedCompanyNames(tx)), ["Paused Co"])
  })

  it("refuses every change while paused, through tables and functions", async () => {
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => writeStudy(tx, paused, study("p-2", "Another"))))
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => recordAudit(tx, paused, "study.edited", null)))
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => setMemberRole(tx, paused, STRANGER, "viewer")))
    assert.deepEqual(await runAs(db, { userId: STRANGER }, (tx) => companyMembers(tx, paused)), [])
  })

  it("refuses to let a member join a paused company", async () => {
    await db.insert(invitations).values({ companyId: paused, email: "a@one.test", role: "viewer", tokenHash: hash("paused-invite"), invitedByEmail: "x", expiresAt: new Date(Date.now() + 86400000) })
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => acceptInvitation(tx, hash("paused-invite"))), (error) => /paused/.test(databaseMessage(error) ?? ""))
  })

  it("a member can never unpause their own company", async () => {
    await assert.rejects(runAs(db, { userId: STRANGER }, (tx) => tx.update(companies).set({ accessPausedAt: null }).where(sql`id = ${paused}::uuid`)))
  })

  it("resumes, with both changes in the company's audit log as HarrierStone", async () => {
    assert.equal(await setCompanyPaused(db, paused, false, "staff@harrierstone.test"), true)
    assert.equal(await setCompanyPaused(db, paused, false, "staff@harrierstone.test"), false)
    const mine = await runAs(db, { userId: STRANGER }, (tx) => memberCompanies(tx))
    assert.deepEqual(mine.map((item) => item.name), ["Paused Co"])
    const log = await runAs(db, { userId: STRANGER }, (tx) => readAudit(tx, paused))
    assert.deepEqual(log.filter((entry) => entry.action.startsWith("access.")).map((entry) => [entry.action, entry.actorEmail]), [
      ["access.resumed", "HarrierStone"],
      ["access.paused", "HarrierStone"],
    ])
  })
})

describe("staff: accounts and the war room", () => {
  it("no client can read or write a company's account record", async () => {
    await saveCompanyAccount(db, companyA, { plan: "pilot", contractStart: "2026-11-01", contractEnd: "2027-02-01", annualValue: 24000, invoiceRef: "INV-1", notes: "Internal" }, "staff@harrierstone.test")
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.select().from(companyAccounts)))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.insert(companyAccounts).values({ companyId: companyB, plan: "paid" })))
  })

  it("reports changed fields only", async () => {
    const changed = await saveCompanyAccount(db, companyA, { plan: "paid", contractStart: "2026-11-01", contractEnd: "2027-02-01", annualValue: 24000, invoiceRef: "INV-1", notes: "Internal" }, "staff@harrierstone.test")
    assert.deepEqual(changed, ["plan"])
  })

  it("counts each company without exposing its content", async () => {
    const list = await adminCompanies(db, "2026-12-15")
    assert.ok(!list.some((company) => company.name === "Sample company"))
    const a = list.find((company) => company.id === companyA)!
    assert.equal(a.members, 4)
    assert.deepEqual(a.owners, ["a@one.test"])
    assert.equal(a.studies.total, 1)
    assert.equal(a.account.plan, "paid")
    assert.equal(a.account.annualValue, 24000)
    assert.ok(a.flags.includes("contract_ending"))
    assert.ok(a.flags.includes("no_sign_in"))
    assert.equal(totalsOf(list).companies, list.length)
    const text = JSON.stringify(list)
    assert.ok(!text.includes("A's study"), "study names never reach the admin view")
  })

  it("hides study and tool names in the activity list", async () => {
    await runAs(db, { userId: USER_A }, (tx) => recordAudit(tx, companyA, "study.deleted", "Secret study"))
    const detail = await adminCompany(db, companyA, "2026-12-15")
    assert.ok(detail)
    const entry = detail.activity.find((item) => item.action === "study.deleted")
    assert.equal(entry?.target, null)
    assert.equal(detail.weeks.length, 12)
    assert.ok(!JSON.stringify(detail).includes("Secret study"))
  })

  it("cancels an invitation and deletes a company only with its exact name", async () => {
    const id = await invite(USER_A, companyA, "later@one.test", "viewer", "staff-cancel")
    assert.equal(await staffRevokeInvitation(db, companyA, id, "staff@harrierstone.test"), true)
    const gone = await createCompany(db, { name: "Gone Co", ownerUserId: null, workspace: { ...defaultWorkspace(), company: "Gone Co" } })
    assert.deepEqual(await staffDeleteCompany(db, gone, "Gone", "staff@harrierstone.test"), { ok: false, error: "Type Gone Co to confirm." })
    assert.deepEqual(await staffDeleteCompany(db, gone, "Gone Co", "staff@harrierstone.test"), { ok: true, name: "Gone Co" })
    assert.equal((await db.select().from(companies).where(sql`id = ${gone}::uuid`)).length, 0)
  })
})

describe("uploads and weekly facts", () => {
  const upload = (by: string, fileName: string): NewUpload => ({
    source: "usage",
    fileName,
    storagePath: null,
    rowsRead: 1,
    mapping: { week: "week" },
    warnings: [],
    uploadedBy: by,
    uploadedByEmail: EMAIL[by],
  })
  const fact = (value: number) => ({ week: "2026-11-02", team: "Platform", metric: "usage.active_users", tool: "Cursor", value, n: value })

  it("a newer upload wins, and rolling it back brings the earlier value back", async () => {
    const first = await runAs(db, { userId: USER_A }, (tx) => saveUpload(tx, companyA, upload(USER_A, "first.csv"), [fact(10)]))
    const second = await runAs(db, { userId: LEAD }, (tx) => saveUpload(tx, companyA, upload(LEAD, "second.csv"), [fact(14)]))
    let facts = await runAs(db, { userId: VIEWER }, (tx) => currentFacts(tx, companyA))
    assert.deepEqual(facts.map((item) => [item.value, item.uploadId]), [[14, second]])
    const replaced = await runAs(db, { userId: USER_A }, (tx) => currentFactsWithFiles(tx, companyA, "usage", ["2026-11-02"]))
    assert.equal(replaced[0]?.fileName, "second.csv")
    assert.equal(await runAs(db, { userId: FINANCE }, (tx) => markRolledBack(tx, companyA, second, EMAIL[FINANCE])), true)
    facts = await runAs(db, { userId: USER_A }, (tx) => currentFacts(tx, companyA))
    assert.deepEqual(facts.map((item) => [item.value, item.uploadId]), [[10, first]])
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => markRolledBack(tx, companyA, second, null)), false, "a roll back happens once")
    const history = await runAs(db, { userId: VIEWER }, (tx) => listUploads(tx, companyA))
    assert.equal(history.find((item) => item.id === second)?.rolledBackByEmail, EMAIL[FINANCE])
  })

  it("a roll back can't be undone, even by an owner writing the column directly", async () => {
    const [row] = await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))
    const rolled = (await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))).find((item) => item.rolledBackAt)
    assert.ok(row && rolled)
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(uploads).set({ rolledBackAt: null }).where(sql`${uploads.id} = ${rolled.id}::uuid`)))
  })

  it("company B and outsiders see none of company A's uploads, facts or mappings", async () => {
    await runAs(db, { userId: USER_A }, (tx) => saveMapping(tx, companyA, "usage", { week: "Week" }))
    for (const userId of [USER_B, STRANGER, null]) {
      await runAs(db, { userId }, async (tx) => {
        assert.deepEqual(await currentFacts(tx, companyA), [])
        assert.deepEqual(await listUploads(tx, companyA), [])
        assert.equal(await readMapping(tx, companyA, "usage"), null)
      })
    }
    assert.deepEqual(await runAs(db, { userId: LEAD }, (tx) => readMapping(tx, companyA, "usage")), { week: "Week" })
  })

  it("viewers, other companies and the Sample company can't upload", async () => {
    await assert.rejects(runAs(db, { userId: VIEWER }, (tx) => saveUpload(tx, companyA, upload(VIEWER, "viewer.csv"), [fact(1)])))
    await assert.rejects(runAs(db, { userId: USER_B }, (tx) => saveUpload(tx, companyA, upload(USER_B, "b.csv"), [fact(1)])))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => saveUpload(tx, SAMPLE_COMPANY_ID, upload(USER_A, "sample.csv"), [fact(1)])))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => saveUpload(tx, companyA, upload(LEAD, "as-someone-else.csv"), [])), "uploads are recorded as the person who made them")
  })

  it("a fact can't be filed under another company's upload or a rolled-back one", async () => {
    const bUpload = await runAs(db, { userId: USER_B }, (tx) => saveUpload(tx, companyB, upload(USER_B, "b.csv"), [fact(3)]))
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => tx.insert(weeklyFacts).values({ companyId: companyA, uploadId: bUpload, ...fact(99), source: "usage" })),
    )
    const rolled = (await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))).find((item) => item.rolledBackAt)
    assert.ok(rolled)
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => tx.insert(weeklyFacts).values({ companyId: companyA, uploadId: rolled.id, ...fact(99), source: "usage" })),
    )
    await assert.rejects(
      runAs(db, { userId: USER_A }, (tx) => tx.insert(weeklyFacts).values({ companyId: companyA, uploadId: rolled.id, ...fact(99), week: "2026-11-03", source: "usage" })),
      "weeks are stored as Mondays",
    )
  })

  it("nobody can change or delete a stored fact", async () => {
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(weeklyFacts).set({ value: 0 })))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.delete(weeklyFacts)))
  })
})

describe("file drops", () => {
  const stored = new Map<string, Uint8Array>()
  let counter = 0
  const files: DropFiles = {
    pathFor: (companyId, fileName) => `${companyId}/drops/${++counter}/${fileName}`,
    save: async (path, bytes) => {
      stored.set(path, bytes)
      return true
    },
    remove: async (paths) => {
      for (const path of paths) stored.delete(path)
    },
  }
  const TOKEN = "a".repeat(43)
  const encode = (text: string) => new TextEncoder().encode(text)
  const drop = (token: string, text: string, fileName = "usage.csv") => receiveDrop(db, files, { token, fileName, bytes: encode(text), today: "2026-12-16" })
  let linkId = ""

  before(async () => {
    await runAs(db, { userId: USER_A }, async (tx) => {
      const workspace = { ...defaultWorkspace(), company: "Company A", teams: [{ id: "platform", name: "Platform", headcount: 20, functionId: "engineering" as const }] }
      await writeWorkspace(tx, companyA, workspace)
      await saveMapping(tx, companyA, "usage", { week: "week", team: "team", tool: "tool", active_users: "active_users" })
      linkId = await createDropLink(tx, companyA, { source: "usage", label: "Weekly usage", tokenHash: hashInviteToken(TOKEN), createdBy: USER_A, createdByEmail: EMAIL[USER_A] })
    })
  })

  it("saves a good file as the link's maker, with the saved mapping", async () => {
    const result = await drop(TOKEN, "week,team,tool,active_users\n2026-11-30,Platform,Cursor,17\n")
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.values_saved, 1)
    const history = await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))
    const upload = history.find((item) => item.id === result.body.upload)
    assert.equal(upload?.via, "drop")
    assert.equal(upload?.dropLinkId, linkId)
    assert.equal(upload?.uploadedByEmail, EMAIL[USER_A])
    assert.ok(upload?.storagePath && stored.has(upload.storagePath))
    const facts = await runAs(db, { userId: VIEWER }, (tx) => currentFacts(tx, companyA))
    assert.ok(facts.some((fact) => fact.week === "2026-11-30" && fact.value === 17))
    const [link] = await runAs(db, { userId: USER_A }, (tx) => listDropLinks(tx, companyA))
    assert.ok(link.lastUsedAt)
    const audit = await runAs(db, { userId: USER_A }, (tx) => readAudit(tx, companyA))
    assert.ok(audit.some((entry) => entry.action === "data.dropped"))
  })

  it("records a file with errors as failed, with row numbers and no values", async () => {
    const result = await drop(TOKEN, "week,team,tool,active_users\n2026-12-07,Platform,Cursor,5\n2026-12-07,Platfrom,Cursor,5\n")
    assert.equal(result.status, 422)
    assert.deepEqual(result.body.errors?.map((item) => item.row), [3])
    const history = await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))
    const upload = history.find((item) => item.id === result.body.upload)
    assert.equal(upload?.status, "failed")
    assert.equal(upload?.factsSaved, 0)
    const facts = await runAs(db, { userId: USER_A }, (tx) => currentFacts(tx, companyA))
    assert.ok(!facts.some((fact) => fact.week === "2026-12-07"), "nothing from a failed file counts")
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => markRolledBack(tx, companyA, upload!.id, null)), false, "a failed file can't be rolled back")
  })

  it("refuses unknown and revoked links, other file types, and big files", async () => {
    assert.equal((await drop("b".repeat(43), "x")).status, 404)
    assert.equal((await drop("short", "x")).status, 404)
    assert.equal((await drop(TOKEN, "x", "usage.pdf")).status, 415)
    const big = await receiveDrop(db, files, { token: TOKEN, fileName: "usage.csv", bytes: new Uint8Array(4 * 1024 * 1024 + 1), today: "2026-12-16" })
    assert.equal(big.status, 413)
    const other = "c".repeat(43)
    const id = await runAs(db, { userId: USER_A }, (tx) => createDropLink(tx, companyA, { source: "usage", label: "Old", tokenHash: hashInviteToken(other), createdBy: USER_A, createdByEmail: null }))
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => revokeDropLink(tx, companyA, id, EMAIL[USER_A])), "Old")
    assert.equal((await drop(other, "week,team,tool,active_users\n2026-11-30,Platform,Cursor,1\n")).status, 404)
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(dropLinks).set({ revokedAt: null }).where(sql`${dropLinks.id} = ${id}::uuid`)), "revoking is final")
  })

  it("needs a saved mapping for the kind of file", async () => {
    const token = "d".repeat(43)
    await runAs(db, { userId: USER_A }, (tx) => createDropLink(tx, companyA, { source: "checkins", label: "Check-ins", tokenHash: hashInviteToken(token), createdBy: USER_A, createdByEmail: null }))
    const result = await drop(token, "week,team,invited,replies\n2026-11-30,Platform,10,5\n")
    assert.equal(result.status, 422)
    assert.match(result.body.errors?.[0]?.message ?? "", /Upload one on the Data page first/)
  })

  it("stops working when its maker can't upload, or the company is paused", async () => {
    const viewerToken = "e".repeat(43)
    await db.insert(dropLinks).values({ companyId: companyA, source: "usage", label: "Viewer's", tokenHash: hashInviteToken(viewerToken), createdBy: VIEWER })
    assert.equal((await drop(viewerToken, "week,team,tool,active_users\n2026-11-30,Platform,Cursor,1\n")).status, 403)
    const bToken = "f".repeat(43)
    await runAs(db, { userId: USER_B }, (tx) => createDropLink(tx, companyB, { source: "usage", label: "B", tokenHash: hashInviteToken(bToken), createdBy: USER_B, createdByEmail: null }))
    await db.update(companies).set({ accessPausedAt: new Date() }).where(sql`id = ${companyB}::uuid`)
    assert.equal((await drop(bToken, "x")).status, 403)
    await db.update(companies).set({ accessPausedAt: null }).where(sql`id = ${companyB}::uuid`)
  })

  it(`takes at most ${DROPS_PER_DAY} files a day per link`, async () => {
    const token = "g".repeat(43)
    const id = await runAs(db, { userId: USER_A }, (tx) => createDropLink(tx, companyA, { source: "usage", label: "Busy", tokenHash: hashInviteToken(token), createdBy: USER_A, createdByEmail: null }))
    await db.insert(uploads).values(Array.from({ length: DROPS_PER_DAY }, () => ({ companyId: companyA, source: "usage", fileName: "x.csv", via: "drop", dropLinkId: id, status: "failed" })))
    assert.equal((await drop(token, "x")).status, 429)
  })

  it("only owners make links; nobody reads the stored hash; other companies see nothing", async () => {
    await assert.rejects(runAs(db, { userId: LEAD }, (tx) => createDropLink(tx, companyA, { source: "usage", label: "Lead", tokenHash: hashInviteToken("h".repeat(43)), createdBy: LEAD, createdByEmail: null })))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.select({ hash: dropLinks.tokenHash }).from(dropLinks)))
    assert.deepEqual(await runAs(db, { userId: USER_B }, (tx) => listDropLinks(tx, companyA)), [])
    assert.deepEqual(await runAs(db, { userId: LEAD }, (tx) => listDropLinks(tx, companyA)), [])
  })
})

describe("daily cleanup", () => {
  it("deletes originals after 90 days and keeps their values", async () => {
    const id = await runAs(db, { userId: USER_A }, (tx) =>
      saveUpload(tx, companyA, { source: "usage", fileName: "old.csv", storagePath: `${companyA}/old/old.csv`, rowsRead: 1, mapping: {}, warnings: [], uploadedBy: USER_A, uploadedByEmail: null }, [
        { week: "2026-06-01", team: "Platform", metric: "usage.active_users", tool: "Cursor", value: 9, n: 9 },
      ]),
    )
    await db.update(uploads).set({ createdAt: new Date("2026-08-01T00:00:00Z") }).where(sql`id = ${id}::uuid`)
    const removed: string[] = []
    const count = await expireOriginals(db, new Date("2026-12-16T07:00:00Z"), async (paths) => {
      removed.push(...paths)
    })
    assert.ok(count >= 1)
    assert.ok(removed.includes(`${companyA}/old/old.csv`))
    const upload = (await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))).find((item) => item.id === id)
    assert.equal(upload?.storagePath, null)
    assert.ok(upload?.originalDeletedAt)
    const facts = await runAs(db, { userId: USER_A }, (tx) => currentFacts(tx, companyA))
    assert.ok(facts.some((fact) => fact.week === "2026-06-01" && fact.value === 9))
  })

  it("runs only with the cron secret", () => {
    const secret = "s".repeat(32)
    assert.equal(cronAuthorized(`Bearer ${secret}`, secret), true)
    assert.equal(cronAuthorized(`Bearer ${"t".repeat(32)}`, secret), false)
    assert.equal(cronAuthorized(null, secret), false)
    assert.equal(cronAuthorized("Bearer ", ""), false)
    assert.equal(cronAuthorized(`Bearer short`, "short"), false, "a short secret is refused")
  })
})

describe("connections", () => {
  const KEY = Buffer.alloc(32, 3)
  const ADMIN_KEY = `sk-admin-${"k".repeat(30)}wxyz`
  const NOW = new Date("2026-12-16T07:00:00Z")
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000
  const okHttp: Http = fakeHttp({
    async getJson(url) {
      const path = new URL(url).pathname.replace("/v1/organization/", "")
      if (path === "projects") return { data: [{ id: "proj_platform", name: "Platform" }, { id: "proj_lab", name: "Lab" }], has_more: false }
      if (path === "costs") {
        return { data: [{ start_time: day("2026-11-30"), results: [{ amount: { value: 19.75 }, project_id: "proj_platform" }, { amount: { value: 4 }, project_id: "proj_lab" }] }], has_more: false }
      }
      return {
        data: [{ start_time: day("2026-12-01"), results: [{ num_model_requests: 2, project_id: "proj_platform", user_id: "u1" }, { num_model_requests: 1, project_id: "proj_platform", user_id: "u2" }] }],
        has_more: false,
      }
    },
  })
  const refusingHttp: Http = fakeHttp({
    async getJson() {
      throw new ConnectorError("auth", "OpenAI refused the key. Check it is the whole key and hasn't been revoked.")
    },
  })
  const deps = (http: Http = okHttp): SyncDeps => ({ key: KEY, now: () => NOW, http: () => http })
  const deadline = NOW.getTime() + 45_000
  let connectionId = ""

  before(async () => {
    await runAs(db, { userId: USER_A }, (tx) =>
      writeWorkspace(tx, companyA, { ...defaultWorkspace(), company: "Company A", teams: [{ id: "platform", name: "Platform", headcount: 20, functionId: "engineering" as const }] }),
    )
  })

  it("an owner connects: the key is checked and sealed, and nobody reads it back", async () => {
    const result = await connectWithKey(db, deps(), { companyId: companyA, adapterId: "openai-api", key: ADMIN_KEY, connectedBy: USER_A, connectedByEmail: EMAIL[USER_A], via: "app" })
    assert.ok(result.ok, JSON.stringify(result))
    connectionId = result.connectionId
    const [secret] = await db.select().from(connectionSecrets).where(sql`connection_id = ${connectionId}::uuid`)
    assert.ok(!secret.ciphertext.includes("kkkk"))
    assert.equal(openSealed(secret.ciphertext, KEY), ADMIN_KEY)
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.select().from(connectionSecrets)))
    const [mine] = await runAs(db, { userId: VIEWER }, (tx) => liveConnections(tx, companyA))
    assert.equal(mine.keyHint, "wxyz")
    assert.deepEqual(mine.settings.teamByProject, { proj_platform: "Platform" }, "a project named like a team is matched")
    assert.deepEqual(await runAs(db, { userId: USER_B }, (tx) => liveConnections(tx, companyA)), [])
    const again = await connectWithKey(db, deps(), { companyId: companyA, adapterId: "openai-api", key: ADMIN_KEY, connectedBy: USER_A, connectedByEmail: null, via: "app" })
    assert.equal(again.ok, false)
    const refused = await connectWithKey(db, deps(refusingHttp), { companyId: companyB, adapterId: "openai-api", key: ADMIN_KEY, connectedBy: USER_B, connectedByEmail: null, via: "app" })
    assert.deepEqual(refused, { ok: false, error: "OpenAI refused the key. Check it is the whole key and hasn't been revoked." })
  })

  it("a sync saves weekly facts as the person who connected, and logs the run", async () => {
    const outcome = await syncConnection(db, deps(), connectionId, "connect", deadline)
    assert.ok(outcome.ok, outcome.error ?? "")
    assert.equal(outcome.valuesSaved, 3)
    const facts = await runAs(db, { userId: VIEWER }, (tx) => currentFacts(tx, companyA))
    assert.ok(facts.some((fact) => fact.metric === "spend.tokens" && fact.team === "Platform" && fact.value === 19.75 && fact.tool === "OpenAI API"))
    assert.ok(facts.some((fact) => fact.metric === "spend.tokens" && fact.team === "" && fact.value === 4))
    assert.ok(facts.some((fact) => fact.metric === "usage.active_users" && fact.team === "Platform" && fact.value === 2))
    const synced = (await runAs(db, { userId: USER_A }, (tx) => listUploads(tx, companyA))).filter((upload) => upload.via === "sync")
    assert.equal(synced.length, 2)
    assert.ok(synced.every((upload) => upload.connectionId === connectionId && upload.uploadedByEmail === EMAIL[USER_A]))
    const [run] = await runAs(db, { userId: VIEWER }, (tx) => recentSyncRuns(tx, companyA))
    assert.equal(run.status, "saved")
    assert.equal(run.weeksFrom, "2026-06-22")
    const [connection] = await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))
    assert.equal(connection.syncedThrough, "2026-12-14")
    assert.equal(connection.lastError, null)
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => markRolledBack(tx, companyA, synced[0].id, null)), true, "a sync can be rolled back like an upload")
  })

  it("failures back off, the third in a row marks it failing, and a good sync clears it", async () => {
    for (const expected of [1, 2, 3]) {
      const outcome = await syncConnection(db, deps(refusingHttp), connectionId, "schedule", deadline)
      assert.equal(outcome.ok, false)
      const [connection] = await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))
      assert.equal(connection.failures, expected)
      assert.equal(connection.status, expected >= 3 ? "failing" : "active")
      assert.match(connection.lastError ?? "", /revoked/)
    }
    const [connection] = await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))
    assert.equal(Date.parse(connection.nextSyncAt) - NOW.getTime(), 24 * 3_600_000)
    assert.ok((await syncConnection(db, deps(), connectionId, "manual", deadline)).ok)
    const [healed] = await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))
    assert.equal(healed.status, "active")
    assert.equal(healed.failures, 0)
    assert.ok(!(await dueConnections(db, NOW)).includes(connectionId), "a fresh sync isn't due again until tomorrow")
  })

  it("stops syncing when the person who connected can no longer add data", async () => {
    const result = await connectWithKey(db, deps(), { companyId: companyB, adapterId: "openai-api", key: ADMIN_KEY, connectedBy: STRANGER, connectedByEmail: EMAIL[STRANGER], via: "app" })
    assert.ok(result.ok)
    const outcome = await syncConnection(db, deps(), result.connectionId, "schedule", deadline)
    assert.match(outcome.error ?? "", /can no longer add data/)
    const facts = await runAs(db, { userId: USER_B }, (tx) => currentFacts(tx, companyB))
    assert.ok(!facts.some((fact) => fact.tool === "OpenAI API"))
  })

  it("members can't write sync results; only owners disconnect, which deletes the key", async () => {
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.update(connections).set({ status: "active", lastError: null })))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.insert(syncRuns).values({ companyId: companyA, connectionId, trigger: "manual" })))
    assert.equal(await runAs(db, { userId: LEAD }, (tx) => disconnect(tx, companyA, connectionId, null)), null)
    assert.equal(await runAs(db, { userId: USER_A }, (tx) => disconnect(tx, companyA, connectionId, EMAIL[USER_A])), "openai-api")
    assert.equal((await db.select().from(connectionSecrets).where(sql`connection_id = ${connectionId}::uuid`)).length, 0)
    assert.deepEqual(await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA)), [])
    await assert.rejects(db.update(connections).set({ disconnectedAt: null }).where(sql`id = ${connectionId}::uuid`), "disconnecting is final")
    const outcome = await syncConnection(db, deps(), connectionId, "manual", deadline)
    assert.equal(outcome.error, "This connection was disconnected.")
  })

  it("a long first sync runs in parts, back to back while there's time, and each part is logged", async () => {
    const asked: string[] = []
    const claudeHttp: Http = fakeHttp({
      async getJson(url) {
        const parsed = new URL(url)
        asked.push(parsed.searchParams.get("starting_date") ?? "")
        const row = { rbac_group_id: "rbac_group_platform", rbac_group_name: "Platform", distinct_user_count: 3, chat_metrics: { message_count: 7 } }
        return parsed.searchParams.has("group_by[]") ? { data: [row], next_page: null } : { data: [{ user: { id: "u1" }, chat_metrics: { message_count: 2 } }], next_page: null }
      },
    })
    const connected = await connectWithKey(db, deps(claudeHttp), { companyId: companyA, adapterId: "claude", key: `analytics-${"k".repeat(30)}`, connectedBy: USER_A, connectedByEmail: EMAIL[USER_A], via: "app" })
    assert.ok(connected.ok, connected.ok ? "" : connected.error)
    if (!connected.ok) return
    const outcome = await syncAsFarAsTime(db, deps(claudeHttp), connected.connectionId, "connect", deadline)
    assert.ok(outcome.ok, outcome.error ?? "")
    assert.equal(outcome.partial, false)
    const runs = (await runAs(db, { userId: VIEWER }, (tx) => recentSyncRuns(tx, companyA))).filter((run) => run.connectionId === connected.connectionId)
    assert.equal(runs.length, 3, "26 weeks in parts of 13, each part repeating the last week saved")
    const [connection] = (await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))).filter((item) => item.id === connected.connectionId)
    assert.equal(connection.syncedThrough, "2026-12-14")
    assert.equal(Date.parse(connection.nextSyncAt) - NOW.getTime(), 20 * 3_600_000, "once complete, the next sync is tomorrow")
    const facts = await runAs(db, { userId: VIEWER }, (tx) => currentFacts(tx, companyA))
    assert.ok(facts.some((fact) => fact.tool === "Claude" && fact.team === "Platform" && fact.metric === "usage.active_users" && fact.week === "2026-06-22" && fact.value === 3))
    assert.ok(facts.some((fact) => fact.tool === "Claude" && fact.week === "2026-12-14"))
    assert.ok(asked.length > 26)
  })

  it("GitHub Copilot connects by installation, never by a pasted key, and saves people per team", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
    const previous = process.env
    process.env = {
      ...previous,
      GITHUB_APP_ID: "123",
      GITHUB_APP_CLIENT_ID: "Iv23test",
      GITHUB_APP_CLIENT_SECRET: "secret",
      GITHUB_APP_SLUG: "harrierstone",
      GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
    }
    try {
      const githubHttp: Http = fakeHttp({
        async getJson(url) {
          const parsed = new URL(url)
          if (parsed.pathname === "/app/installations/4242") return { account: { login: "acme", type: "Organization" }, suspended_at: null }
          if (parsed.pathname.endsWith("/teams")) return parsed.searchParams.get("page") === "1" ? [{ slug: "platform", name: "Platform" }] : []
          if (parsed.pathname.endsWith("/organization-28-day/latest")) return { download_links: [] }
          const kind = parsed.pathname.endsWith("users-1-day") ? "users" : "teams"
          return { download_links: [`https://files.example/${kind}.ndjson`] }
        },
        postJson: async () => ({ token: "ghs_install" }),
        getText: async (url) => (url.includes("users") ? '{"user_id":1,"used_chat":true}\n{"user_id":2,"used_chat":true}\n' : '{"user_id":1,"slug":"platform"}\n'),
      })
      const pasted = await connectWithKey(db, deps(githubHttp), { companyId: companyA, adapterId: "github-copilot", key: ADMIN_KEY, connectedBy: USER_A, connectedByEmail: EMAIL[USER_A], via: "app" })
      assert.equal(pasted.ok, false, "a pasted key isn't an installation")
      const connected = await connectWithKey(db, deps(githubHttp), { companyId: companyA, adapterId: "github-copilot", key: "4242", connectedBy: USER_A, connectedByEmail: EMAIL[USER_A], via: "app" })
      assert.ok(connected.ok, connected.ok ? "" : connected.error)
      if (!connected.ok) return
      assert.equal(connected.label, "GitHub organization acme, 1 team")
      const outcome = await syncConnection(db, deps(githubHttp), connected.connectionId, "connect", deadline)
      assert.ok(outcome.ok, outcome.error ?? "")
      assert.equal(outcome.partial, true, "26 weeks of days run in parts of four weeks")
      const [connection] = (await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))).filter((item) => item.id === connected.connectionId)
      assert.deepEqual(connection.settings.teamByProject, { platform: "Platform" }, "a GitHub team named like a roster team is matched")
      const facts = await runAs(db, { userId: VIEWER }, (tx) => currentFacts(tx, companyA))
      assert.ok(facts.some((fact) => fact.tool === "GitHub Copilot" && fact.team === "Platform" && fact.metric === "usage.active_users" && fact.value === 1))
      assert.ok(outcome.notes.some((note) => /2 people used GitHub Copilot/.test(note)))
    } finally {
      process.env = previous
    }
  })

  it("connect links: study leads make them, they work once, and the stored hash stays hidden", async () => {
    const token = "c".repeat(43)
    const make = (userId: string, hash: string, expiresAt = new Date(NOW.getTime() + 7 * 86_400_000)) =>
      runAs(db, { userId }, (tx) =>
        createInvite(tx, companyA, { adapterId: "openai-api", recipientName: "Sam", recipientEmail: "sam@one.test", tokenHash: hash, createdBy: userId, createdByEmail: EMAIL[userId], expiresAt }),
      )
    await make(LEAD, hashInviteToken(token))
    await assert.rejects(make(VIEWER, hashInviteToken("v".repeat(43))))
    await assert.rejects(runAs(db, { userId: USER_A }, (tx) => tx.select({ hash: connectionInvites.tokenHash }).from(connectionInvites)))
    assert.equal((await runAs(db, { userId: USER_A }, (tx) => openInvites(tx, companyA, NOW))).length, 1)
    assert.deepEqual(await runAs(db, { userId: VIEWER }, (tx) => openInvites(tx, companyA, NOW)), [])

    const first = await redeemInvite(db, deps(), { token, key: ADMIN_KEY, deadline })
    assert.equal(first.status, 200, first.message)
    const [connection] = (await runAs(db, { userId: USER_A }, (tx) => liveConnections(tx, companyA))).filter((item) => item.adapterId === "openai-api")
    assert.equal(connection.connectedVia, "link")
    assert.equal(connection.connectedByEmail, EMAIL[LEAD])
    assert.equal((await redeemInvite(db, deps(), { token, key: ADMIN_KEY, deadline })).status, 410)
    assert.equal((await redeemInvite(db, deps(), { token: "z".repeat(43), key: ADMIN_KEY, deadline })).status, 404)

    const old = "o".repeat(43)
    await make(LEAD, hashInviteToken(old), new Date(NOW.getTime() - 1000))
    assert.match((await redeemInvite(db, deps(), { token: old, key: ADMIN_KEY, deadline })).message, /expired/)
  })
})

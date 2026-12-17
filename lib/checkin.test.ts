import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { after, before, describe, it } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { sql } from "drizzle-orm"
import { checkinAnswers, checkinInvites, checkinRecipients, checkinWaves } from "../db/schema"
import { CHECKIN_QUESTIONS, PULSE_ITEMS, parseRecipients, planWaves, questionsFor, waveFacts } from "./checkin"
import {
  checkInStatus,
  closeWaves,
  deleteRecipients,
  dueWave,
  purgeLists,
  replaceRecipients,
  replyView,
  runCheckIns,
  saveReply,
  sendWave,
  stopEmails,
  type CheckInDeps,
} from "./checkin-store"
import { currentFacts } from "./data-repo"
import { applyFacts, stripFactRows } from "./facts"
import { checkInMessage, type CheckInEmail } from "./checkin-email"
import { createCompany, runAs, writeStudy, type Db } from "./repo"
import { blankStudy } from "./study"
import { refreshGraph } from "./chain"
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
const ROLLOUT = "2027-01-13"

function makeStudy(id: string): Study {
  const study = blankStudy({ company: "Acme", name: "Copilot pilot", functionId: "engineering", investmentKind: "seats", tool: "GitHub Copilot", population: "Engineers", owner: "Dana", rolloutDate: ROLLOUT })
  study.id = id
  study.teams = [
    { id: "alpha", name: "Alpha", roleId: "r", headcount: 10, arm: "treatment" },
    { id: "beta", name: "Beta", roleId: "r", headcount: 10, arm: "control" },
    { id: "gamma", name: "Gamma", roleId: "r", headcount: 3, arm: "treatment" },
  ]
  refreshGraph(study)
  return study
}

function list(prefix: string, team: string, count: number): string {
  return Array.from({ length: count }, (_, index) => `${prefix}${index}@acme.test,${team}`).join("\n")
}

describe("check-in questions and waves", () => {
  it("asks the tool questions only of the group with the tool, after go-live", () => {
    assert.equal(questionsFor("baseline", "treatment").length, 4)
    assert.equal(questionsFor("followup", "control").length, 4)
    assert.deepEqual(questionsFor("followup", "treatment").map((question) => question.number), [1, 2, 3, 4, 5, 6, 7, 8])
    assert.equal(PULSE_ITEMS.length, 6)
    assert.deepEqual(PULSE_ITEMS.filter((item) => item.reverse).map((item) => item.id), ["unnecessary", "load"])
  })

  it("plans a baseline a week before go-live and a follow-up in the last week, with a mid-point when asked", () => {
    const study = makeStudy("plan")
    const [baseline, final] = planWaves(study)
    assert.equal(baseline.sendOn, "2027-01-06")
    assert.equal(baseline.closesOn, "2027-01-20")
    assert.equal(baseline.remindOn, "2027-01-09")
    assert.equal(baseline.week, "2027-01-04")
    assert.equal(final.slot, "final")
    assert.equal(final.sendOn, "2027-03-03")
    const node = study.graph.nodes.find((item) => item.kind === "experience")!
    node.followUpWeek = "mid"
    assert.deepEqual(planWaves(study).map((wave) => wave.slot), ["baseline", "mid", "final"])
  })

  it("reads a recipient list, keeping only groups that receive the check-in", () => {
    const study = makeStudy("parse")
    const csv = `Email,Team\nA@acme.test,Alpha\na@acme.test,Alpha\nb@acme.test,Beta\nc@acme.test,Gamma\nnot-an-email,Alpha\nd@acme.test,Delta`
    const parsed = parseRecipients(csv, study)
    assert.deepEqual(parsed.rows, [
      { email: "a@acme.test", teamId: "alpha" },
      { email: "b@acme.test", teamId: "beta" },
    ])
    assert.equal(parsed.errors.length, 2)
    assert.match(parsed.warnings.join(" "), /Gamma/)
    assert.match(parsed.warnings.join(" "), /1 repeated address/)
    assert.deepEqual(parseRecipients("name,team\nx,Alpha", study).errors, ["The file needs two columns: email and team."])
  })

  it("never saves an average from fewer people than the floor", () => {
    const { facts, hidden } = waveFacts({
      week: "2027-01-04",
      tool: "GitHub Copilot",
      teams: makeStudy("facts").teams,
      counts: [
        { teamId: "alpha", invited: 10, replied: 5 },
        { teamId: "beta", invited: 10, replied: 2 },
      ],
      answers: [
        ...[1, 2, 3, 4, 5].map((value) => ({ teamId: "alpha", question: 1, value })),
        ...[4, 4].map((value) => ({ teamId: "beta", question: 1, value })),
      ],
      floor: 5,
    })
    assert.equal(hidden, 1)
    assert.deepEqual(
      facts.filter((fact) => fact.metric === "checkin.q1"),
      [{ week: "2027-01-04", team: "Alpha", tool: "GitHub Copilot", metric: "checkin.q1", value: 3, n: 5 }],
    )
    assert.equal(facts.filter((fact) => fact.metric === "checkin.replies").length, 2)
  })

  it("turns saved totals into experience scores, flipping reversed questions, and condition ratings", () => {
    const study = makeStudy("apply")
    const fact = (week: string, team: string, metric: string, value: number, n: number) => ({ week, team, metric, tool: "GitHub Copilot", value, n, source: "checkins", uploadId: "u1" })
    const applied = applyFacts(study, [
      fact("2027-01-04", "Alpha", "checkin.invited", 10, 10),
      fact("2027-01-04", "Alpha", "checkin.replies", 6, 6),
      fact("2027-01-04", "Alpha", "checkin.q3", 4, 6),
      fact("2027-03-01", "Alpha", "checkin.q3", 2, 6),
      fact("2027-03-01", "Alpha", "checkin.q5", 4.5, 6),
      fact("2027-03-01", "Alpha", "checkin.q7", 3.5, 6),
      fact("2027-03-01", "Beta", "checkin.q1", 3, 4),
      fact("2027-03-01", "Alpha", "checkin.q1", 3, 3),
      fact("2027-03-01", "Other team", "checkin.q1", 3, 9),
    ])
    const baseline = applied.pulses.find((wave) => wave.kind === "baseline")!
    const followup = applied.pulses.find((wave) => wave.kind === "followup")!
    assert.equal(baseline.invited, 10)
    assert.deepEqual(baseline.scores, [{ arm: "treatment", construct: "Effort fits the work", mean: 2, n: 6 }])
    assert.deepEqual(
      followup.scores.map((score) => [score.construct, score.mean]),
      [
        ["Effort fits the work", 4],
        ["Usefulness", 4.5],
      ],
    )
    const manager = applied.graph.nodes.find((node) => node.conditionId === "manager")!
    assert.deepEqual(manager.ratings, [{ teamId: "alpha", mean: 3.5, n: 6 }])
    const stored = stripFactRows(applied)
    assert.deepEqual(stored.pulses, [])
    assert.equal(stored.graph.nodes.find((node) => node.conditionId === "manager")!.ratings, undefined)
    assert.equal(stored.shadowedByFacts, undefined)
  })

  it("writes an email that says answers are grouped, voluntary and can be stopped", () => {
    const message = checkInMessage({
      to: "a@acme.test",
      sender: "Dana",
      company: "Acme",
      link: "https://x/checkin/t",
      stopLink: "https://x/api/checkin/stop/t",
      closesOn: "January 20, 2027",
      floor: 5,
      reminder: true,
    })
    assert.equal(message.subject, "Reminder: a short check-in from Acme")
    assert.match(message.text, /at least 5 people/)
    assert.match(message.text, /voluntary/)
    assert.match(message.html, /Stop these emails/)
    assert.doesNotMatch(message.text + message.subject, /[·—!]/)
  })
})

describe("check-in storage", () => {
  let client: PGlite
  let db: Db
  let company = ""
  const key = randomBytes(32)
  let outbox: CheckInEmail[] = []
  let refuse = new Set<string>()
  const deps: CheckInDeps = {
    key,
    origin: "https://hs.test",
    canSend: true,
    send: async (messages) => {
      outbox.push(...messages)
      return new Set(messages.map((message) => message.to).filter((to) => !refuse.has(to)))
    },
  }
  const tokenOf = (message: CheckInEmail) => message.link.split("/").pop()!

  before(async () => {
    client = new PGlite()
    await client.exec(SHIM)
    await client.query("insert into auth.users (id, email) values ($1, $2)", [OWNER, "dana@acme.test"])
    db = drizzle(client) as unknown as Db
    await migrate(drizzle(client), { migrationsFolder: "db/migrations" })
    company = await createCompany(db, { name: "Acme", ownerUserId: OWNER, workspace: { ...defaultWorkspace(), company: "Acme" } })
    await runAs(db, { userId: OWNER }, (tx) => writeStudy(tx, company, makeStudy("s1")))
  })

  after(async () => {
    await client.close()
  })

  async function save(change: (study: Study) => void) {
    const study = makeStudy("s1")
    change(study)
    await runAs(db, { userId: OWNER }, (tx) => writeStudy(tx, company, study))
  }

  it("keeps people, links and answers out of reach of every signed-in request", async () => {
    for (const table of ["checkin_recipients", "checkin_waves", "checkin_invites", "checkin_answers"]) {
      await assert.rejects(
        runAs(db, { userId: OWNER }, (tx) => tx.execute(sql.raw(`select * from public.${table}`))),
        (error: Error & { cause?: Error }) => /permission denied/.test(`${error.message} ${error.cause?.message ?? ""}`),
        table,
      )
    }
  })

  it("seals addresses and sends the baseline only after the notice, before the week of go-live", async () => {
    const study = makeStudy("s1")
    const rows = parseRecipients(`email,team\n${list("a", "Alpha", 10)}\n${list("b", "Beta", 10)}`, study).rows
    const saved = await replaceRecipients(db, key, { companyId: company, studyId: "s1", rows, addedBy: OWNER, addedByEmail: "dana@acme.test" })
    assert.equal(saved.added, 20)
    const [stored] = await db.select().from(checkinRecipients).limit(1)
    assert.doesNotMatch(stored.emailSealed, /@/)

    const [baseline] = planWaves(study)
    const blocked = await sendWave(db, deps, { studyId: "s1", wave: baseline, sentBy: OWNER, sentByEmail: null, today: "2027-01-06" })
    assert.deepEqual(blocked, { ok: false, error: "Mark the employee notice as sent first. People should hear about the check-in before it arrives." })

    await save((item) => {
      item.graph.nodes.find((node) => node.kind === "experience")!.noticeSentAt = "2027-01-01"
    })
    const late = await sendWave(db, deps, { studyId: "s1", wave: baseline, sentBy: OWNER, sentByEmail: null, today: "2027-01-11" })
    assert.equal(late.ok, false)

    refuse = new Set(["b9@acme.test"])
    const sent = await sendWave(db, deps, { studyId: "s1", wave: baseline, sentBy: OWNER, sentByEmail: null, today: "2027-01-06" })
    assert.deepEqual(sent, { ok: true, invited: 20, emailed: 19 })
    assert.equal(outbox.length, 20)
    assert.match(outbox[0].link, /^https:\/\/hs\.test\/checkin\/[A-Za-z0-9_-]{43}$/)
    const again = await sendWave(db, deps, { studyId: "s1", wave: baseline, sentBy: OWNER, sentByEmail: null, today: "2027-01-06" })
    assert.deepEqual(again, { ok: false, error: "This check-in was already sent." })
  })

  it("takes one anonymous reply per link, asks only the baseline questions, and closes on time", async () => {
    const alpha = outbox.filter((message) => message.to.startsWith("a"))
    const now = new Date("2027-01-07T12:00:00Z")
    const view = await replyView(db, tokenOf(alpha[0]), now)
    assert.equal(view.state, "open")
    assert.equal(view.questions.length, 4)
    assert.equal(view.company, "Acme")

    for (const [index, message] of alpha.slice(0, 6).entries()) {
      const result = await saveReply(db, tokenOf(message), [
        { question: 1, value: 4 },
        { question: 3, value: index % 2 === 0 ? 2 : 4 },
        { question: 5, value: 5 },
      ], now)
      assert.deepEqual(result, { ok: true })
    }
    assert.deepEqual(await saveReply(db, tokenOf(alpha[0]), [{ question: 1, value: 1 }], now), { ok: false, error: "This check-in was already answered from this link." })
    const beta = outbox.filter((message) => message.to.startsWith("b"))
    for (const message of beta.slice(0, 2)) await saveReply(db, tokenOf(message), [{ question: 1, value: 2 }], now)
    assert.equal((await replyView(db, tokenOf(alpha[0]), now)).state, "answered")
    assert.equal((await replyView(db, tokenOf(alpha[9]), new Date("2027-01-21T00:00:00Z"))).state, "closed")
    assert.equal((await replyView(db, "not-a-real-token-at-all-xxxxxxxx", now)).state, "unknown")

    const answers = await db.select().from(checkinAnswers)
    assert.equal(answers.length, 14)
    assert.ok(answers.every((answer) => answer.question !== 5), "a question the person wasn't asked is dropped")
    assert.deepEqual(Object.keys(answers[0]).sort(), ["arm", "companyId", "id", "question", "teamId", "value", "waveId"])
  })

  it("honors a stop request, re-sends failed emails and reminds only people who haven't answered", async () => {
    const alpha = outbox.filter((message) => message.to.startsWith("a"))
    assert.equal(await stopEmails(db, tokenOf(alpha[9])), true)
    assert.equal((await replyView(db, tokenOf(alpha[9]))).stopped, true)

    outbox = []
    refuse = new Set()
    const day = await runCheckIns(db, deps, new Date("2027-01-09T07:00:00Z"), Date.now() + 60_000)
    assert.equal(day.sent, 0)
    const retried = outbox.filter((message) => !message.reminder).map((message) => message.to)
    assert.deepEqual(retried, ["b9@acme.test"])
    const reminded = outbox.filter((message) => message.reminder).map((message) => message.to).sort()
    // 20 asked, 8 answered, 1 stopped, and b9's email only went out today.
    assert.equal(reminded.length, 10)
    assert.ok(!reminded.includes("b9@acme.test"))
    assert.ok(!reminded.includes("a9@acme.test"))
    assert.ok(!reminded.includes("a0@acme.test"))

    outbox = []
    await runCheckIns(db, deps, new Date("2027-01-10T07:00:00Z"), Date.now() + 60_000)
    assert.equal(outbox.length, 0, "one reminder per wave")

    const saved = await replaceRecipients(db, key, { companyId: company, studyId: "s1", rows: [{ email: "a9@acme.test", teamId: "alpha" }, { email: "new@acme.test", teamId: "alpha" }], addedBy: OWNER, addedByEmail: null })
    assert.deepEqual(saved, { added: 1, stopped: 1 })
    const status = await checkInStatus(db, company, "s1")
    assert.deepEqual(status.recipients, [{ teamId: "alpha", people: 1 }])
    assert.equal(status.stopped, 1)
    assert.equal(status.waves[0].invited, 20)
    assert.equal(status.waves[0].replied, 8)
  })

  it("saves a closed wave's group totals as facts, leaving out groups under the floor", async () => {
    assert.equal(await closeWaves(db, new Date("2027-01-19T00:00:00Z")), 0, "still open")
    assert.equal(await closeWaves(db, new Date("2027-01-21T00:00:00Z")), 1)
    const facts = await runAs(db, { userId: OWNER }, (tx) => currentFacts(tx, company))
    const metrics = facts.map((fact) => `${fact.team} ${fact.metric} ${fact.value} ${fact.n}`).sort()
    assert.deepEqual(metrics, [
      "Alpha checkin.invited 10 10",
      "Alpha checkin.q1 4 6",
      "Alpha checkin.q3 3 6",
      "Alpha checkin.replies 6 6",
      "Beta checkin.invited 10 10",
      "Beta checkin.replies 2 2",
    ])
    assert.ok(facts.every((fact) => fact.week === "2027-01-04" && fact.tool === "GitHub Copilot"))
    const [wave] = await db.select().from(checkinWaves)
    assert.ok(wave.resultsSavedAt && wave.uploadId)
    const read = applyFacts(makeStudy("s1"), facts)
    assert.equal(read.pulses[0].kind, "baseline")
    assert.deepEqual(read.pulses[0].scores.map((score) => [score.construct, score.mean]), [
      ["Quality", 4],
      ["Effort fits the work", 3],
    ])
  })

  it("sends the follow-up on its date and deletes the list 30 days after it closes", async () => {
    const study = makeStudy("s1")
    study.graph.nodes.find((node) => node.kind === "experience")!.noticeSentAt = "2027-01-01"
    assert.equal(dueWave(study, ["baseline"], "2027-03-02"), null)
    assert.equal(dueWave(study, ["baseline"], "2027-03-03")?.slot, "final")
    assert.equal(dueWave(study, [], "2027-01-12"), null, "a missed baseline isn't sent after go-live week starts")

    outbox = []
    const day = await runCheckIns(db, deps, new Date("2027-03-03T07:00:00Z"), Date.now() + 60_000)
    assert.equal(day.sent, 1)
    assert.deepEqual(outbox.map((message) => message.to), ["new@acme.test"])
    const followup = await replyView(db, tokenOf(outbox[0]))
    assert.equal(followup.questions.length, 8)

    await closeWaves(db, new Date("2027-03-18T00:00:00Z"))
    assert.equal(await purgeLists(db, new Date("2027-04-10T00:00:00Z")), 0)
    assert.equal(await purgeLists(db, new Date("2027-04-18T00:00:00Z")), 2)
    assert.equal((await db.select().from(checkinRecipients)).length, 0)
    assert.equal((await db.select().from(checkinInvites)).length, 0)
    assert.equal((await db.select().from(checkinAnswers)).length, 0)
    const facts = await runAs(db, { userId: OWNER }, (tx) => currentFacts(tx, company))
    assert.ok(facts.length >= 6, "saved totals stay")
    assert.equal(await deleteRecipients(db, company, "s1"), 0)
  })

  it("keeps the eight questions in the approved order", () => {
    assert.deepEqual(
      CHECKIN_QUESTIONS.map((question) => question.id),
      ["quality", "unnecessary", "load", "autonomy", "useful", "confidence", "manager", "time"],
    )
  })
})

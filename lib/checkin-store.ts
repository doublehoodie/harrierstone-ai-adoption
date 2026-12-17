import { createHmac } from "node:crypto"
import { and, eq, gt, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm"
import { checkinAnswers, checkinInvites, checkinRecipients, checkinWaves, companies, studies } from "../db/schema"
import {
  CHECKIN_QUESTIONS,
  KEEP_RECIPIENTS_DAYS,
  armOf,
  audienceGroups,
  experienceNode,
  planWaves,
  questionsFor,
  waveFacts,
  type CheckInQuestion,
  type PlannedWave,
  type RecipientRow,
  type WaveKind,
  type WaveSlot,
} from "./checkin"
import { open, seal } from "./connector/secret-box"
import { saveUpload } from "./data-repo"
import { addDays, daysBetween, longDate, mondayOf, todayISO } from "./dates"
import { hashInviteToken, newInviteToken } from "./invite-token"
import type { CheckInEmail } from "./checkin-email"
import { allRows, type Db } from "./repo"
import type { Arm, Study } from "./types"

/*
 * Check-in storage. Every call runs on the server's admin connection, because no request role may read these
 * tables; callers check the member's role first. Email addresses and link secrets are sealed with the
 * connector key. Answers are stored with a group and a wave, never with the link or the person.
 */

export interface CheckInDeps {
  key: Buffer
  /** Sends emails and returns the addresses that were accepted. */
  send: (messages: CheckInEmail[]) => Promise<Set<string>>
  /** The site's address, for links. */
  origin: string
  /** False when email isn't set up: nothing is sent or opened, but closed waves are still saved and old lists deleted. */
  canSend: boolean
}

export function emailHash(email: string, key: Buffer): string {
  return createHmac("sha256", key).update(`checkin:${email.trim().toLowerCase()}`).digest("hex")
}

export function replyLink(origin: string, token: string): string {
  return `${origin}/checkin/${token}`
}

export function stopLink(origin: string, token: string): string {
  return `${origin}/api/checkin/stop/${token}`
}

async function studyDoc(db: Db, studyId: string): Promise<{ study: Study; companyId: string; company: string } | null> {
  const [row] = await db
    .select({ doc: studies.doc, companyId: studies.companyId, company: companies.name })
    .from(studies)
    .innerJoin(companies, eq(companies.id, studies.companyId))
    .where(eq(studies.id, studyId))
  if (!row) return null
  const study = row.doc as Study
  study.company = row.company
  return { study, companyId: row.companyId, company: row.company }
}

/* Recipient lists */

/**
 * Replaces the study's list. People who asked to stop stay stopped, even when they are on the new list.
 * Returns how many people will receive the check-in.
 */
export async function replaceRecipients(
  db: Db,
  key: Buffer,
  input: { companyId: string; studyId: string; rows: RecipientRow[]; addedBy: string; addedByEmail: string | null },
): Promise<{ added: number; stopped: number }> {
  const { companyId, studyId, rows } = input
  return db.transaction(async (tx) => {
    const stoppedRows = await tx
      .select({ emailHash: checkinRecipients.emailHash })
      .from(checkinRecipients)
      .where(and(eq(checkinRecipients.studyId, studyId), eq(checkinRecipients.companyId, companyId), isNotNull(checkinRecipients.optedOutAt)))
    const stopped = new Set(stoppedRows.map((row) => row.emailHash))
    await tx
      .delete(checkinRecipients)
      .where(and(eq(checkinRecipients.studyId, studyId), eq(checkinRecipients.companyId, companyId), isNull(checkinRecipients.optedOutAt)))
    const fresh = rows.map((row) => ({ ...row, hash: emailHash(row.email, key) })).filter((row) => !stopped.has(row.hash))
    for (let start = 0; start < fresh.length; start += 500) {
      await tx.insert(checkinRecipients).values(
        fresh.slice(start, start + 500).map((row) => ({
          companyId,
          studyId,
          teamId: row.teamId,
          emailSealed: seal(row.email, key),
          emailHash: row.hash,
          addedBy: input.addedBy,
          addedByEmail: input.addedByEmail,
        })),
      )
    }
    return { added: fresh.length, stopped: rows.length - fresh.length }
  })
}

/** Deletes the whole list, including stop requests. Links already sent keep working until their wave closes. */
export async function deleteRecipients(db: Db, companyId: string, studyId: string): Promise<number> {
  const removed = await db
    .delete(checkinRecipients)
    .where(and(eq(checkinRecipients.studyId, studyId), eq(checkinRecipients.companyId, companyId)))
    .returning({ id: checkinRecipients.id })
  return removed.length
}

export interface WaveStatus {
  id: string
  slot: WaveSlot
  kind: WaveKind
  week: string
  sentAt: string
  closesAt: string
  remindOn: string | null
  remindedAt: string | null
  resultsSavedAt: string | null
  invited: number
  emailed: number
  replied: number
  byTeam: { teamId: string; invited: number; replied: number }[]
}

export interface CheckInStatus {
  recipients: { teamId: string; people: number }[]
  stopped: number
  waves: WaveStatus[]
}

/** Counts only: people per group on the list, and per wave how many were asked and replied. */
export async function checkInStatus(db: Db, companyId: string, studyId: string): Promise<CheckInStatus> {
  const people = allRows<{ teamId: string; people: number; stopped: boolean }>(
    await db.execute(sql`
      select team_id as "teamId", (opted_out_at is not null) as stopped, count(*)::int as people
      from public.checkin_recipients where study_id = ${studyId} and company_id = ${companyId}
      group by team_id, (opted_out_at is not null)
    `),
  )
  const waves = await db
    .select()
    .from(checkinWaves)
    .where(and(eq(checkinWaves.studyId, studyId), eq(checkinWaves.companyId, companyId)))
  const counts = waves.length
    ? allRows<{ waveId: string; teamId: string; invited: number; emailed: number; replied: number }>(
        await db.execute(sql`
          select wave_id as "waveId", team_id as "teamId", count(*)::int as invited,
            count(emailed_at)::int as emailed, count(answered_on)::int as replied
          from public.checkin_invites where wave_id in (${sql.join(waves.map((wave) => sql`${wave.id}`), sql`, `)})
          group by wave_id, team_id
        `),
      )
    : []
  const order: WaveSlot[] = ["baseline", "mid", "final"]
  return {
    recipients: people.filter((row) => !row.stopped).map((row) => ({ teamId: row.teamId, people: row.people })),
    stopped: people.filter((row) => row.stopped).reduce((sum, row) => sum + row.people, 0),
    waves: waves
      .map((wave) => {
        const rows = counts.filter((row) => row.waveId === wave.id)
        return {
          id: wave.id,
          slot: wave.slot as WaveSlot,
          kind: wave.kind as WaveKind,
          week: wave.week,
          sentAt: wave.sentAt.toISOString(),
          closesAt: wave.closesAt.toISOString(),
          remindOn: wave.remindOn,
          remindedAt: wave.remindedAt?.toISOString() ?? null,
          resultsSavedAt: wave.resultsSavedAt?.toISOString() ?? null,
          invited: rows.reduce((sum, row) => sum + row.invited, 0),
          emailed: rows.reduce((sum, row) => sum + row.emailed, 0),
          replied: rows.reduce((sum, row) => sum + row.replied, 0),
          byTeam: rows.map((row) => ({ teamId: row.teamId, invited: row.invited, replied: row.replied })),
        }
      })
      .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot)),
  }
}

/* Sending */

/** Why a wave can't go out now, or null when it can. */
export function sendBlock(study: Study, wave: PlannedWave, today: string): string | null {
  const node = experienceNode(study)
  if (study.showExperience === false || !node) return "The employee check-in is turned off for this study."
  if (study.pausedAt) return "Collection is paused. Resume it from the rollout settings."
  if (!node.noticeSentAt) return "Mark the employee notice as sent first. People should hear about the check-in before it arrives."
  // Results are filed by week, and a week before the week of go-live reads as the baseline.
  if (wave.kind === "baseline" && mondayOf(today) >= mondayOf(study.design.rolloutDate)) {
    return "The baseline has to go out before the week of go-live, and that week has come."
  }
  if (wave.kind === "followup" && today < study.design.rolloutDate) return "A follow-up goes out after go-live."
  return null
}

/** The wave that should be out by today and isn't: the baseline before go-live, a follow-up once its date comes. */
export function dueWave(study: Study, sent: WaveSlot[], today: string): PlannedWave | null {
  const planned = planWaves(study)
  const due = planned.filter((wave) => !sent.includes(wave.slot) && wave.sendOn <= today && today < wave.closesOn)
  return due.filter((wave) => !sendBlock(study, wave, today)).pop() ?? null
}

/** The next wave not sent yet, for "Send now". */
export function nextWave(study: Study, sent: WaveSlot[]): PlannedWave | null {
  return planWaves(study).find((wave) => !sent.includes(wave.slot)) ?? null
}

async function sentSlots(db: Db, studyId: string): Promise<WaveSlot[]> {
  const rows = await db.select({ slot: checkinWaves.slot }).from(checkinWaves).where(eq(checkinWaves.studyId, studyId))
  return rows.map((row) => row.slot as WaveSlot)
}

export type SendResult = { ok: true; invited: number; emailed: number } | { ok: false; error: string }

/**
 * Opens a wave: one link per person on the list in a group that receives the check-in, then the emails.
 * A wave goes out once; a second call for the same slot changes nothing.
 */
export async function sendWave(
  db: Db,
  deps: CheckInDeps,
  input: { studyId: string; wave: PlannedWave; sentBy: string; sentByEmail: string | null; today?: string },
): Promise<SendResult> {
  const loaded = await studyDoc(db, input.studyId)
  if (!loaded) return { ok: false, error: "That study no longer exists." }
  const { study, companyId, company } = loaded
  const today = input.today ?? todayISO()
  const blocked = sendBlock(study, input.wave, today)
  if (blocked) return { ok: false, error: blocked }
  const groups = audienceGroups(study)
  const arms = new Map(groups.map((team) => [team.id, armOf(team)]))
  const people = await db
    .select({ id: checkinRecipients.id, teamId: checkinRecipients.teamId, emailSealed: checkinRecipients.emailSealed })
    .from(checkinRecipients)
    .where(and(eq(checkinRecipients.studyId, study.id), eq(checkinRecipients.companyId, companyId), isNull(checkinRecipients.optedOutAt)))
  const reached = people.filter((person) => arms.has(person.teamId))
  if (reached.length === 0) return { ok: false, error: "Upload the list of people to ask first." }

  // A late or early send keeps the planned reply window and reminder gap, counted from the day it goes out.
  const sendOn = today
  const closesAt = new Date(`${addDays(sendOn, daysBetween(input.wave.sendOn, input.wave.closesOn))}T23:59:59Z`)
  const remindOn = input.wave.remindOn ? addDays(sendOn, daysBetween(input.wave.sendOn, input.wave.remindOn)) : null
  const tokens = new Map<string, string>()
  const opened = await db.transaction(async (tx) => {
    const [wave] = await tx
      .insert(checkinWaves)
      .values({
        companyId,
        studyId: study.id,
        slot: input.wave.slot,
        kind: input.wave.kind,
        week: mondayOf(sendOn),
        tool: study.tool.trim(),
        closesAt,
        remindOn,
        sentBy: input.sentBy,
        sentByEmail: input.sentByEmail,
      })
      .onConflictDoNothing()
      .returning({ id: checkinWaves.id })
    if (!wave) return null
    for (let start = 0; start < reached.length; start += 500) {
      await tx.insert(checkinInvites).values(
        reached.slice(start, start + 500).map((person) => {
          const { token, hash } = newInviteToken()
          tokens.set(person.id, token)
          return {
            companyId,
            waveId: wave.id,
            recipientId: person.id,
            teamId: person.teamId,
            arm: arms.get(person.teamId) as Arm,
            tokenHash: hash,
            tokenSealed: seal(token, deps.key),
          }
        }),
      )
    }
    return wave.id
  })
  if (!opened) return { ok: false, error: "This check-in was already sent." }
  const emailed = await deliver(db, deps, opened, false)
  return { ok: true, invited: reached.length, emailed }
}

/** Emails a wave's links that haven't gone out yet, or, for a reminder, those not answered yet. Returns how many were sent. */
async function deliver(db: Db, deps: CheckInDeps, waveId: string, reminder: boolean, now = new Date()): Promise<number> {
  const [wave] = await db.select().from(checkinWaves).where(eq(checkinWaves.id, waveId))
  if (!wave) return 0
  const loaded = await studyDoc(db, wave.studyId)
  if (!loaded) return 0
  const node = experienceNode(loaded.study)
  const rows = await db
    .select({ id: checkinInvites.id, tokenSealed: checkinInvites.tokenSealed, emailSealed: checkinRecipients.emailSealed })
    .from(checkinInvites)
    .innerJoin(checkinRecipients, eq(checkinRecipients.id, checkinInvites.recipientId))
    .where(
      and(
        eq(checkinInvites.waveId, waveId),
        isNull(checkinRecipients.optedOutAt),
        // A reminder skips anyone whose first email went out in the last day.
        reminder ? and(isNull(checkinInvites.answeredOn), lt(checkinInvites.emailedAt, new Date(now.getTime() - 86_400_000))) : isNull(checkinInvites.emailedAt),
      ),
    )
  const messages: (CheckInEmail & { inviteId: string })[] = []
  for (const row of rows) {
    if (!row.tokenSealed) continue
    try {
      const token = open(row.tokenSealed, deps.key)
      messages.push({
        inviteId: row.id,
        to: open(row.emailSealed, deps.key),
        sender: node?.senderName || loaded.study.owner || loaded.company,
        company: loaded.company,
        link: replyLink(deps.origin, token),
        stopLink: stopLink(deps.origin, token),
        closesOn: longDate(wave.closesAt.toISOString().slice(0, 10)),
        floor: loaded.study.privacyFloor,
        reminder,
      })
    } catch (error) {
      console.error("Check-in link couldn't be opened", row.id, error)
    }
  }
  if (messages.length === 0) return 0
  const accepted = await deps.send(messages)
  const done = messages.filter((message) => accepted.has(message.to)).map((message) => message.inviteId)
  if (!reminder && done.length > 0) {
    for (let start = 0; start < done.length; start += 1000) {
      await db.update(checkinInvites).set({ emailedAt: now }).where(inArray(checkinInvites.id, done.slice(start, start + 1000)))
    }
  }
  return done.length
}

/* Replies */

export interface ReplyView {
  state: "open" | "answered" | "closed" | "unknown"
  company: string
  tool: string
  closesOn: string
  questions: CheckInQuestion[]
  floor: number
  stopped: boolean
}

async function inviteByToken(db: Db, token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null
  const [row] = await db
    .select({
      id: checkinInvites.id,
      teamId: checkinInvites.teamId,
      arm: checkinInvites.arm,
      answeredOn: checkinInvites.answeredOn,
      recipientId: checkinInvites.recipientId,
      companyId: checkinInvites.companyId,
      waveId: checkinWaves.id,
      kind: checkinWaves.kind,
      closesAt: checkinWaves.closesAt,
      studyId: checkinWaves.studyId,
      tool: checkinWaves.tool,
      company: companies.name,
    })
    .from(checkinInvites)
    .innerJoin(checkinWaves, eq(checkinWaves.id, checkinInvites.waveId))
    .innerJoin(companies, eq(companies.id, checkinInvites.companyId))
    .where(eq(checkinInvites.tokenHash, hashInviteToken(token)))
  return row ?? null
}

export async function replyView(db: Db, token: string, now = new Date()): Promise<ReplyView> {
  const invite = await inviteByToken(db, token)
  if (!invite) return { state: "unknown", company: "", tool: "", closesOn: "", questions: [], floor: 5, stopped: false }
  const loaded = await studyDoc(db, invite.studyId)
  let stopped = false
  if (invite.recipientId) {
    const [person] = await db.select({ optedOutAt: checkinRecipients.optedOutAt }).from(checkinRecipients).where(eq(checkinRecipients.id, invite.recipientId))
    stopped = Boolean(person?.optedOutAt)
  }
  const state = invite.answeredOn ? "answered" : invite.closesAt <= now ? "closed" : "open"
  return {
    state,
    company: invite.company,
    tool: invite.tool || "the tool",
    closesOn: longDate(invite.closesAt.toISOString().slice(0, 10)),
    questions: questionsFor(invite.kind as WaveKind, invite.arm as Arm),
    floor: loaded?.study.privacyFloor ?? 5,
    stopped,
  }
}

export type ReplyResult = { ok: true } | { ok: false; error: string }

/** Saves one reply. The answers go in with the group and wave only, and the link is marked used in the same step. */
export async function saveReply(db: Db, token: string, answers: { question: number; value: number }[], now = new Date()): Promise<ReplyResult> {
  const invite = await inviteByToken(db, token)
  if (!invite) return { ok: false, error: "This link isn't valid. Use the link in your most recent check-in email." }
  if (invite.closesAt <= now) return { ok: false, error: "This check-in has closed." }
  const asked = new Set(questionsFor(invite.kind as WaveKind, invite.arm as Arm).map((question) => question.number))
  const kept = answers.filter((answer) => asked.has(answer.question) && Number.isInteger(answer.value) && answer.value >= 1 && answer.value <= 5)
  return db.transaction(async (tx) => {
    const marked = await tx
      .update(checkinInvites)
      .set({ answeredOn: now.toISOString().slice(0, 10) })
      .where(and(eq(checkinInvites.id, invite.id), isNull(checkinInvites.answeredOn)))
      .returning({ id: checkinInvites.id })
    if (marked.length === 0) return { ok: false as const, error: "This check-in was already answered from this link." }
    if (kept.length > 0) {
      await tx.insert(checkinAnswers).values(
        // Shuffled, so the order rows are stored in says nothing about the order of the questions.
        shuffle(kept).map((answer) => ({ companyId: invite.companyId, waveId: invite.waveId, teamId: invite.teamId, arm: invite.arm, ...answer })),
      )
    }
    return { ok: true as const }
  })
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[copy[index], copy[other]] = [copy[other], copy[index]]
  }
  return copy
}

/** Stops check-in email to the person this link was sent to, for this study. Unknown links change nothing. */
export async function stopEmails(db: Db, token: string): Promise<boolean> {
  const invite = await inviteByToken(db, token)
  if (!invite?.recipientId) return false
  await db
    .update(checkinRecipients)
    .set({ optedOutAt: new Date() })
    .where(and(eq(checkinRecipients.id, invite.recipientId), isNull(checkinRecipients.optedOutAt)))
  return true
}

/* The daily job */

export interface DailyCheckIns {
  sent: number
  emailed: number
  reminded: number
  closed: number
  purged: number
}

/**
 * Once a day: sends the waves that are due, re-sends links whose email failed, sends reminders, saves the
 * results of closed waves, and deletes lists 30 days after a study's last wave closes.
 */
export async function runCheckIns(db: Db, deps: CheckInDeps, now: Date, deadline: number): Promise<DailyCheckIns> {
  const today = now.toISOString().slice(0, 10)
  const result: DailyCheckIns = { sent: 0, emailed: 0, reminded: 0, closed: 0, purged: 0 }

  if (deps.canSend) await sendDue(db, deps, now, today, deadline, result)
  result.closed = await closeWaves(db, now, deadline)
  result.purged = await purgeLists(db, now)
  return result
}

async function sendDue(db: Db, deps: CheckInDeps, now: Date, today: string, deadline: number, result: DailyCheckIns): Promise<void> {
  const studyIds = (await db.selectDistinct({ studyId: checkinRecipients.studyId }).from(checkinRecipients).where(isNull(checkinRecipients.optedOutAt))).map(
    (row) => row.studyId,
  )
  for (const studyId of studyIds) {
    if (Date.now() > deadline) break
    const loaded = await studyDoc(db, studyId)
    if (!loaded) continue
    const wave = dueWave(loaded.study, await sentSlots(db, studyId), today)
    if (!wave) continue
    const sender = await listOwner(db, studyId)
    if (!sender) continue
    const sent = await sendWave(db, deps, { studyId, wave, sentBy: sender.userId, sentByEmail: sender.email, today })
    if (sent.ok) {
      result.sent += 1
      result.emailed += sent.emailed
    }
  }

  const open = await db.select().from(checkinWaves).where(and(gt(checkinWaves.closesAt, now), isNull(checkinWaves.resultsSavedAt)))
  for (const wave of open) {
    if (Date.now() > deadline) break
    result.emailed += await deliver(db, deps, wave.id, false, now)
    if (wave.remindOn && wave.remindOn <= today && !wave.remindedAt) {
      result.reminded += await deliver(db, deps, wave.id, true, now)
      await db.update(checkinWaves).set({ remindedAt: now }).where(eq(checkinWaves.id, wave.id))
    }
  }
}

/** Who a scheduled wave is recorded as sent by: whoever uploaded the study's list. */
async function listOwner(db: Db, studyId: string): Promise<{ userId: string; email: string | null } | null> {
  const [row] = await db
    .select({ userId: checkinRecipients.addedBy, email: checkinRecipients.addedByEmail })
    .from(checkinRecipients)
    .where(eq(checkinRecipients.studyId, studyId))
    .orderBy(sql`${checkinRecipients.addedAt} desc`)
    .limit(1)
  return row ?? null
}

/** Saves each closed wave's group totals as one upload of check-in facts. Averages from fewer people than the floor are left out. */
export async function closeWaves(db: Db, now: Date, deadline = Infinity): Promise<number> {
  const closed = await db.select().from(checkinWaves).where(and(lte(checkinWaves.closesAt, now), isNull(checkinWaves.resultsSavedAt)))
  let saved = 0
  for (const wave of closed) {
    if (Date.now() > deadline) break
    const loaded = await studyDoc(db, wave.studyId)
    if (!loaded) continue
    const counts = allRows<{ teamId: string; invited: number; replied: number }>(
      await db.execute(sql`
        select team_id as "teamId", count(*)::int as invited, count(answered_on)::int as replied
        from public.checkin_invites where wave_id = ${wave.id} group by team_id
      `),
    )
    const answers = await db
      .select({ teamId: checkinAnswers.teamId, question: checkinAnswers.question, value: checkinAnswers.value })
      .from(checkinAnswers)
      .where(eq(checkinAnswers.waveId, wave.id))
    const { facts, hidden } = waveFacts({ week: wave.week, tool: wave.tool, teams: loaded.study.teams, counts, answers, floor: loaded.study.privacyFloor })
    const invited = counts.reduce((sum, row) => sum + row.invited, 0)
    const replied = counts.reduce((sum, row) => sum + row.replied, 0)
    await db.transaction(async (tx) => {
      const uploadId = await saveUpload(
        tx,
        wave.companyId,
        {
          source: "checkins",
          fileName: `${loaded.study.name || "Study"}: ${wave.slot === "baseline" ? "baseline" : wave.slot === "mid" ? "mid-point" : "follow-up"} check-in`,
          storagePath: null,
          via: "checkin",
          rowsRead: replied,
          mapping: {},
          warnings: hidden > 0 ? [`${hidden} group ${hidden === 1 ? "average was" : "averages were"} left out because fewer than ${loaded.study.privacyFloor} people answered.`] : [],
          detail: { studyId: wave.studyId, waveId: wave.id, slot: wave.slot, invited, replied },
          uploadedBy: wave.sentBy,
          uploadedByEmail: wave.sentByEmail,
        },
        facts,
      )
      await tx.update(checkinWaves).set({ resultsSavedAt: now, uploadId }).where(eq(checkinWaves.id, wave.id))
    })
    saved += 1
  }
  return saved
}

/**
 * Deletes a study's list, links and raw answers 30 days after its last planned wave closes. The saved group
 * totals stay. Returns how many people were deleted.
 */
export async function purgeLists(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - KEEP_RECIPIENTS_DAYS * 86_400_000)
  const finished = await db
    .select({ studyId: checkinWaves.studyId })
    .from(checkinWaves)
    .where(and(eq(checkinWaves.slot, "final"), lt(checkinWaves.closesAt, cutoff), isNotNull(checkinWaves.resultsSavedAt)))
  let removed = 0
  for (const { studyId } of finished) {
    const waveIds = (await db.select({ id: checkinWaves.id }).from(checkinWaves).where(eq(checkinWaves.studyId, studyId))).map((row) => row.id)
    if (waveIds.length > 0) {
      await db.delete(checkinAnswers).where(inArray(checkinAnswers.waveId, waveIds))
      await db.delete(checkinInvites).where(inArray(checkinInvites.waveId, waveIds))
    }
    const gone = await db.delete(checkinRecipients).where(eq(checkinRecipients.studyId, studyId)).returning({ id: checkinRecipients.id })
    removed += gone.length
  }
  return removed
}

/** For the test email: the questions the group with the tool gets after go-live, which is the longest version. */
export function previewQuestions(): CheckInQuestion[] {
  return [...CHECKIN_QUESTIONS]
}

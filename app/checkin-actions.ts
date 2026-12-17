"use server"

import { revalidatePath } from "next/cache"
import { audit, currentAccess, getStudy, guard, isReadOnlySample, SAMPLE_READ_ONLY } from "@/lib/store"
import { experienceNode, parseRecipients, SLOT_LABEL } from "@/lib/checkin"
import { checkInStatus, deleteRecipients, nextWave, replaceRecipients, sendBlock, sendWave } from "@/lib/checkin-store"
import { connectorKey, hasConnectorKey } from "@/lib/connector/secret-box"
import { database } from "@/lib/db"
import { longDate, todayISO } from "@/lib/dates"
import { mailConfigured, sendCheckInEmails } from "@/lib/mail"
import type { ActionResult } from "@/lib/result"
import { currentViewer, requestOrigin } from "@/lib/session"
import type { Study } from "@/lib/types"

/*
 * The employee check-in, for owners and study leads: the list of people to ask, a test to yourself, and sending
 * the next wave now instead of waiting for its date. Waves also go out on their own, from the daily job.
 */

const NO_KEY = "HarrierStone can't store email addresses on this server yet. Ask HarrierStone to finish setup."
const NO_MAIL = "Email isn't set up on this server yet, so check-ins can't be sent."

/** After guard("study.edit"): the signed-in member and the study, which must be in the company in view and not the sample. */
async function editableStudy(studyId: string): Promise<{ ok: true; study: Study; companyId: string; userId: string; email: string } | { ok: false; error: string }> {
  const viewer = await currentViewer()
  if (viewer?.kind !== "member") return { ok: false, error: "Sign in to manage the check-in." }
  const study = await getStudy(studyId)
  if (!study) return { ok: false, error: "That study is no longer here." }
  if (await isReadOnlySample(study)) return { ok: false, error: SAMPLE_READ_ONLY }
  const { companyId } = await currentAccess()
  return { ok: true, study, companyId, userId: viewer.userId, email: viewer.email }
}

function refresh(studyId: string) {
  revalidatePath(`/studies/${studyId}`, "layout")
}

export async function uploadCheckInList(studyId: string, csv: string): Promise<ActionResult> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const ready = await editableStudy(studyId)
  if (!ready.ok) return ready
  if (!hasConnectorKey()) return { ok: false, error: NO_KEY }
  const parsed = parseRecipients(csv, ready.study, experienceNode(ready.study))
  if (parsed.rows.length === 0) return { ok: false, error: parsed.errors[0] ?? "The file has no one to ask." }
  if (parsed.errors.length > 0) {
    const more = parsed.errors.length > 3 ? ` And ${parsed.errors.length - 3} more.` : ""
    return { ok: false, error: `Fix these rows and upload again. ${parsed.errors.slice(0, 3).join(" ")}${more}` }
  }
  const saved = await replaceRecipients(database(), connectorKey(), {
    companyId: ready.companyId,
    studyId,
    rows: parsed.rows,
    addedBy: ready.userId,
    addedByEmail: ready.email || null,
  })
  await audit("checkin.list_uploaded", ready.study.name, { people: saved.added, stopped: saved.stopped })
  refresh(studyId)
  const warnings = [...parsed.warnings]
  if (saved.stopped > 0) warnings.push(`${saved.stopped} ${saved.stopped === 1 ? "person" : "people"} asked to stop check-in emails, so they stay off the list.`)
  return { ok: true, warnings }
}

export async function deleteCheckInList(studyId: string): Promise<ActionResult> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const ready = await editableStudy(studyId)
  if (!ready.ok) return ready
  const removed = await deleteRecipients(database(), ready.companyId, studyId)
  await audit("checkin.list_deleted", ready.study.name, { people: removed })
  refresh(studyId)
  return { ok: true }
}

/** Emails the member a preview link. Nothing they enter there is saved. */
export async function sendCheckInTest(studyId: string): Promise<ActionResult> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const ready = await editableStudy(studyId)
  if (!ready.ok) return ready
  if (!mailConfigured()) return { ok: false, error: NO_MAIL }
  if (!ready.email) return { ok: false, error: "Your account has no email address to send the test to." }
  const origin = await requestOrigin()
  const preview = `${origin}/checkin/preview/${encodeURIComponent(studyId)}`
  const node = experienceNode(ready.study)
  const sent = await sendCheckInEmails([
    {
      to: ready.email,
      sender: node?.senderName || ready.study.owner || ready.study.company,
      company: ready.study.company,
      link: preview,
      stopLink: preview,
      closesOn: longDate(todayISO()),
      floor: ready.study.privacyFloor,
      reminder: false,
    },
  ])
  if (!sent.has(ready.email)) return { ok: false, error: "The test email wasn't sent. Try again in a minute." }
  return { ok: true, warnings: [`Test sent to ${ready.email}. Its link opens a preview, and nothing entered there is saved.`] }
}

/** Sends the next wave today. The same checks as a scheduled send apply. */
export async function sendCheckInNow(studyId: string): Promise<ActionResult> {
  const denied = await guard("study.edit")
  if (denied) return denied
  const ready = await editableStudy(studyId)
  if (!ready.ok) return ready
  if (!hasConnectorKey()) return { ok: false, error: NO_KEY }
  if (!mailConfigured()) return { ok: false, error: NO_MAIL }
  const db = database()
  const status = await checkInStatus(db, ready.companyId, studyId)
  const wave = nextWave(ready.study, status.waves.map((item) => item.slot))
  if (!wave) return { ok: false, error: "Every check-in for this study has been sent." }
  const blocked = sendBlock(ready.study, wave, todayISO())
  if (blocked) return { ok: false, error: blocked }
  const result = await sendWave(db, { key: connectorKey(), send: sendCheckInEmails, origin: await requestOrigin(), canSend: true }, {
    studyId,
    wave,
    sentBy: ready.userId,
    sentByEmail: ready.email || null,
  })
  if (!result.ok) return result
  await audit("checkin.sent", ready.study.name, { wave: wave.slot, invited: result.invited, emailed: result.emailed })
  refresh(studyId)
  const missed = result.invited - result.emailed
  return {
    ok: true,
    warnings: [
      `${SLOT_LABEL[wave.slot]} check-in sent to ${result.emailed} of ${result.invited} people.`,
      ...(missed > 0 ? [`${missed} emails didn't go out. HarrierStone tries them again tomorrow.`] : []),
    ],
  }
}

"use client"

import { useState } from "react"
import { deleteCheckInList, sendCheckInNow, sendCheckInTest, uploadCheckInList } from "@/app/checkin-actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { UploadButton } from "@/components/use-runner"
import { useCan } from "@/components/viewer"
import { KEEP_RECIPIENTS_DAYS, SLOT_LABEL, audienceGroups, planWaves, type CheckInPanel } from "@/lib/checkin"
import { shortDate } from "@/lib/dates"
import type { ChainNode, Study } from "@/lib/types"

type Run = (work: () => Promise<{ ok: true; warnings?: string[] } | { ok: false; error: string } | void>) => void

function pct(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%"
}

/**
 * Sending the employee check-in: the list of people to ask, each wave's date and reply count, a test to yourself,
 * and sending the next wave now. Counts only: no address is ever sent to the browser.
 */
export function CheckInSending({ study, node, panel, pending, run }: { study: Study; node: ChainNode; panel: CheckInPanel | null; pending: boolean; run: Run }) {
  const canEdit = useCan("study.edit")
  const [confirm, setConfirm] = useState<"delete" | "send" | null>(null)
  if (!panel) {
    return (
      <section className="stack">
        <p className="kicker">Sending</p>
        <p className="text-sm text-muted">Check-ins aren&apos;t sent from the Sample company.</p>
      </section>
    )
  }
  const groups = audienceGroups(study, node)
  const people = panel.recipients.reduce((sum, row) => sum + row.people, 0)
  const sent = new Map(panel.waves.map((wave) => [wave.slot, wave]))
  const planned = planWaves(study, node)
  const next = planned.find((wave) => !sent.has(wave.slot))
  const nextGroupsReached = panel.recipients.filter((row) => groups.some((group) => group.id === row.teamId)).reduce((sum, row) => sum + row.people, 0)
  const ready = panel.mailReady && panel.storeReady
  const channel = node.channel ?? "email"

  return (
    <section className="stack">
      <p className="kicker">Sending</p>
      {!panel.storeReady && <p className="text-sm">HarrierStone can&apos;t store email addresses on this server yet. Ask HarrierStone to finish setup.</p>}
      {!panel.mailReady && <p className="text-sm">Email isn&apos;t set up on this server yet, so check-ins can&apos;t be sent.</p>}
      {channel === "slack" && <p className="text-sm">Slack sending comes in a later release. Until then, the check-in goes by email.</p>}

      <div className="stack" style={{ gap: "0.35rem" }}>
        <p className="font-semibold text-sm">People to ask</p>
        {people === 0 ? (
          <p className="text-sm text-muted">No list yet</p>
        ) : (
          groups.map((group) => {
            const row = panel.recipients.find((item) => item.teamId === group.id)
            return (
              <p key={group.id} className="text-sm">
                <strong>{group.name}.</strong> {row ? `${row.people} ${row.people === 1 ? "person" : "people"}` : "No one on the list"}
              </p>
            )
          })
        )}
        {panel.stopped > 0 && (
          <p className="text-sm text-muted">
            {panel.stopped} {panel.stopped === 1 ? "person" : "people"} asked to stop check-in emails.
          </p>
        )}
        <p className="text-sm text-muted">
          A .csv file with an email column and a team column, one row per person. Team names match the groups above. Addresses are encrypted, used only to send
          the check-in, and deleted {KEEP_RECIPIENTS_DAYS} days after the last check-in closes. Ask your IT team to allow email from HarrierStone so it isn&apos;t
          filtered as spam.
        </p>
        {canEdit && (
          <div className="row">
            <UploadButton
              label={people === 0 ? "Upload the list" : "Replace the list"}
              disabled={pending || !panel.storeReady}
              onFile={(csv) => run(() => uploadCheckInList(study.id, csv))}
            />
            {people > 0 && (
              <button type="button" className="btn btn-danger" disabled={pending} onClick={() => setConfirm("delete")}>
                Delete the list
              </button>
            )}
          </div>
        )}
      </div>

      <div className="stack" style={{ gap: "0.35rem" }}>
        <p className="font-semibold text-sm">Check-ins</p>
        {planned.map((wave) => {
          const done = sent.get(wave.slot)
          return (
            <p key={wave.slot} className="text-sm">
              <strong>{SLOT_LABEL[wave.slot]}.</strong>{" "}
              {done
                ? `Sent ${shortDate(done.sentAt.slice(0, 10))}. ${done.replied} of ${done.invited} replied (${pct(done.replied, done.invited)}). ${
                    done.resultsSaved ? "Closed, results saved." : `Open until ${shortDate(done.closesAt.slice(0, 10))}.`
                  }${done.emailed < done.invited ? ` ${done.invited - done.emailed} emails still to go out.` : ""}`
                : `Goes out ${shortDate(wave.sendOn)}.`}
            </p>
          )
        })}
        {!node.noticeSentAt && <p className="text-sm">Mark the employee notice as sent before the first check-in goes out.</p>}
        {canEdit && (
          <div className="row">
            <button type="button" className="btn btn-ghost" disabled={pending || !panel.mailReady} onClick={() => run(() => sendCheckInTest(study.id))}>
              Send a test to me
            </button>
            {next && (
              <button type="button" className="btn btn-ghost" disabled={pending || !ready || nextGroupsReached === 0} onClick={() => setConfirm("send")}>
                Send now
              </button>
            )}
          </div>
        )}
      </div>

      {confirm === "delete" && (
        <ConfirmDialog
          title="Delete the list?"
          confirmLabel="Delete the list"
          danger
          pending={pending}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            run(() => deleteCheckInList(study.id))
          }}
        >
          <p>
            This deletes all {people} addresses, and the record of who asked to stop. Links already sent keep working until their check-in closes. Check-ins
            planned later won&apos;t go out until you upload a list again.
          </p>
        </ConfirmDialog>
      )}
      {confirm === "send" && next && (
        <ConfirmDialog
          title={`Send the ${SLOT_LABEL[next.slot].toLowerCase()} check-in now?`}
          confirmLabel="Send now"
          pending={pending}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            run(() => sendCheckInNow(study.id))
          }}
        >
          <p>
            It goes to {nextGroupsReached} {nextGroupsReached === 1 ? "person" : "people"} today instead of {shortDate(next.sendOn)}, and stays open for 14 days. An
            email can&apos;t be taken back once it&apos;s sent.
          </p>
        </ConfirmDialog>
      )}
    </section>
  )
}

/** Run mode: replies per group from the latest check-in sent, and the response rate. */
export function CheckInReplies({ study, node, panel }: { study: Study; node: ChainNode; panel: CheckInPanel | null }) {
  const latest = panel?.waves[panel.waves.length - 1]
  const groups = audienceGroups(study, node)
  return (
    <section className="stack">
      <p className="kicker">Status</p>
      {latest ? (
        <>
          <p className="text-sm">{SLOT_LABEL[latest.slot]} check-in</p>
          {groups.map((group) => {
            const row = latest.byTeam.find((item) => item.teamId === group.id)
            return (
              <p key={group.id} className="text-sm">
                <strong>{group.name}.</strong> {row ? `${row.replied} of ${row.invited} replied` : "Not asked"}
              </p>
            )
          })}
          <p className="text-sm">
            <span className="kicker">Response rate</span>
            <br />
            {pct(latest.replied, latest.invited)}
            {latest.invited > 0 && latest.replied / latest.invited < 0.4 ? ". Under 40%, so the experience numbers will be thin." : ""}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">No check-in sent yet</p>
      )}
    </section>
  )
}

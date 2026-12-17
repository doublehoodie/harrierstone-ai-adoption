import { hashInviteToken } from "../invite-token"
import { can } from "../permissions"
import { memberCompanies, runAs, type Db } from "../repo"
import { liveAdapter } from "./registry"
import { inviteByHash } from "./store"
import { auditAs, claimInvite, connectWithKey, syncAsFarAsTime, type SyncDeps } from "./sync"

/*
 * A connect link: someone without a HarrierStone account, such as the company's IT admin, enters a key for one
 * system. The link is single-use and expires; the connection runs as the member who made the link.
 */

export type InviteState =
  | { state: "open"; companyName: string; adapterId: string; recipientName: string; createdByEmail: string | null }
  | { state: "invalid" | "used" | "revoked" | "expired" | "paused" }

export async function inviteState(db: Db, token: string, now: Date): Promise<InviteState> {
  if (token.length < 32) return { state: "invalid" }
  const invite = await inviteByHash(db, hashInviteToken(token))
  if (!invite || !liveAdapter(invite.adapterId)) return { state: "invalid" }
  if (invite.usedAt) return { state: "used" }
  if (invite.revokedAt) return { state: "revoked" }
  if (invite.expiresAt <= now) return { state: "expired" }
  if (invite.pausedAt) return { state: "paused" }
  return { state: "open", companyName: invite.companyName, adapterId: invite.adapterId, recipientName: invite.recipientName, createdByEmail: invite.createdByEmail }
}

export const CLOSED_MESSAGE: Record<Exclude<InviteState["state"], "open">, string> = {
  invalid: "This link isn't valid. Check you copied the whole link, or ask for a new one.",
  used: "This link has already been used. Each link connects once. Ask for a new one if you need to connect again.",
  revoked: "This link was cancelled. Ask whoever sent it for a new one.",
  expired: "This link has expired. Links last a week. Ask whoever sent it for a new one.",
  paused: "This company's access to HarrierStone is paused, so nothing can be connected right now.",
}

export async function redeemInvite(db: Db, deps: SyncDeps, input: { token: string; key: string; deadline: number }): Promise<{ status: number; ok: boolean; message: string }> {
  const now = deps.now()
  const state = await inviteState(db, input.token, now)
  if (state.state !== "open") return { status: state.state === "invalid" ? 404 : 410, ok: false, message: CLOSED_MESSAGE[state.state] }
  const invite = (await inviteByHash(db, hashInviteToken(input.token)))!
  const role = (await runAs(db, { userId: invite.createdBy }, (tx) => memberCompanies(tx))).find((item) => item.id === invite.companyId)?.role ?? null
  if (!can(role, "data.upload")) return { status: 403, ok: false, message: "The person who sent this link can no longer add data. Ask them, or an owner, for a new link." }
  const result = await connectWithKey(db, deps, {
    companyId: invite.companyId,
    adapterId: invite.adapterId,
    key: input.key,
    connectedBy: invite.createdBy,
    connectedByEmail: invite.createdByEmail,
    via: "link",
    claim: claimInvite(invite.id, now),
  })
  if (!result.ok) return { status: 400, ok: false, message: result.error }
  const name = liveAdapter(invite.adapterId)?.name ?? invite.adapterId
  await auditAs(db, invite.createdBy, invite.companyId, "connection.connected", name, { method: "admin-key", via: "link", by: invite.recipientEmail })
  const sync = await syncAsFarAsTime(db, deps, result.connectionId, "connect", input.deadline)
  const after = sync.ok
    ? "The first sync finished. You can close this page."
    : "The first sync didn't finish. HarrierStone tries again tomorrow, and the people using it can see why."
  return { status: 200, ok: true, message: `Connected to ${state.companyName}. ${after}` }
}

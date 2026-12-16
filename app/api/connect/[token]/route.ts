import { database } from "@/lib/db"
import { realDeps } from "@/lib/connector/sync"
import { redeemInvite } from "@/lib/connector/redeem"
import { connectorKey, hasConnectorKey } from "@/lib/connector/secret-box"

/*
 * Finishes a connect link. The link's secret is the permission: it is single-use and expires.
 * The key is checked with the system, sealed, and the first sync runs.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!hasConnectorKey()) return reply(503, false, "HarrierStone can't store keys yet. Try again later.")
  const length = Number(request.headers.get("content-length") ?? "0")
  if (length > 10_000) return reply(413, false, "That's too long to be a key.")
  const body = (await request.json().catch(() => null)) as { key?: unknown } | null
  const key = typeof body?.key === "string" ? body.key : ""
  const result = await redeemInvite(database(), realDeps(connectorKey()), { token, key, deadline: Date.now() + 45_000 })
  return reply(result.status, result.ok, result.message)
}

function reply(status: number, ok: boolean, message: string) {
  return Response.json({ ok, message }, { status, headers: { "cache-control": "no-store" } })
}

import { todayInZone } from "@/lib/dates"
import { renewalFeedIcs } from "@/lib/renewals"
import { workspaceForCalendarToken } from "@/lib/store"

export const dynamic = "force-dynamic"

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const workspace = await workspaceForCalendarToken(token)
  if (!workspace) return new Response("Not found", { status: 404, headers: feedHeaders() })
  const today = todayInZone(workspace.timeZone)
  const body = renewalFeedIcs(
    workspace.investments.filter((investment) => !investment.archived),
    today,
  )
  return new Response(body, { headers: { ...feedHeaders(), "Content-Type": "text/calendar; charset=utf-8" } })
}

function feedHeaders(): Record<string, string> {
  return {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  }
}

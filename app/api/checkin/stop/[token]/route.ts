import { database } from "@/lib/db"
import { stopEmails } from "@/lib/checkin-store"

/*
 * Stop check-in email for one person. A plain visit (an email scanner, or a click) only opens the page that
 * asks to confirm, so nothing changes until the person presses the button. A POST stops it, which is also what
 * mail apps send for the one-click unsubscribe header.
 */
export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return Response.redirect(new URL(`/checkin/${encodeURIComponent(token)}?stop=1`, request.url), 303)
}

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  try {
    const stopped = await stopEmails(database(), token)
    return Response.json({ ok: stopped }, { status: stopped ? 200 : 404 })
  } catch (error) {
    console.error("Check-in stop not saved", error)
    return Response.json({ ok: false }, { status: 500 })
  }
}

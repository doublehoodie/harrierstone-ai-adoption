import { database } from "@/lib/db"
import { saveReply } from "@/lib/checkin-store"

/*
 * A check-in reply. No account: the link's secret is the only credential, and it works once.
 * The answers are saved with the person's group and the wave, never with the link.
 */
export const dynamic = "force-dynamic"

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const body = (await request.json().catch(() => null)) as { answers?: unknown } | null
  const answers = Array.isArray(body?.answers)
    ? body.answers
        .map((entry) => entry as { question?: unknown; value?: unknown })
        .filter((entry) => typeof entry.question === "number" && typeof entry.value === "number")
        .map((entry) => ({ question: entry.question as number, value: entry.value as number }))
        .slice(0, 20)
    : []
  try {
    const result = await saveReply(database(), token, answers)
    return Response.json(result, { status: result.ok ? 200 : 409 })
  } catch (error) {
    console.error("Check-in reply not saved", error)
    return Response.json({ ok: false, error: "Your answers weren't saved. Try again in a minute." }, { status: 500 })
  }
}

import { database } from "@/lib/db"
import { MAX_DROP_BYTES, receiveDrop } from "@/lib/drop"
import { dropPath, removeFiles, saveFile } from "@/lib/file-store"

/*
 * Receives a file sent to a drop link. No sign-in: the secret in the link is the permission.
 *   curl --data-binary @usage.csv "https://www.harrierstone.com/api/drop/<link>?name=usage.csv"
 *   curl -F file=@usage.csv "https://www.harrierstone.com/api/drop/<link>"
 * Answers in JSON: what was saved, or the row errors.
 */
export const dynamic = "force-dynamic"

function reply(status: number, body: unknown) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const declared = Number(request.headers.get("content-length") ?? 0)
  if (declared > MAX_DROP_BYTES + 64 * 1024) return reply(413, { ok: false, error: "Files sent to a drop link can be at most 4 MB. Split it by week or month." })

  let fileName = new URL(request.url).searchParams.get("name") ?? ""
  let bytes: Uint8Array
  try {
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const form = await request.formData()
      const file = form.get("file")
      if (!(file instanceof File)) return reply(400, { ok: false, error: 'Send the file in a form field called "file".' })
      fileName ||= file.name
      bytes = new Uint8Array(await file.arrayBuffer())
    } else {
      bytes = new Uint8Array(await request.arrayBuffer())
    }
  } catch {
    return reply(400, { ok: false, error: "The file couldn't be read from the request. Send it again." })
  }

  try {
    const result = await receiveDrop(
      database(),
      { pathFor: dropPath, save: saveFile, remove: removeFiles },
      { token, fileName, bytes, today: new Date().toISOString().slice(0, 10) },
    )
    return reply(result.status, result.body)
  } catch (error) {
    console.error("Drop not received", error)
    return reply(500, { ok: false, error: "HarrierStone couldn't save the file. Nothing was saved. Send it again in a few minutes." })
  }
}

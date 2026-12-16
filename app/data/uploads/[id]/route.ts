import { readUpload } from "@/lib/data-repo"
import { downloadLink } from "@/lib/file-store"
import { asMember, audit, guard } from "@/lib/store"

/** Downloads an upload's original file, through a link that works for one minute. Same roles as uploading. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await guard("data.upload")
  if (denied) return new Response(denied.error, { status: 403 })
  const { id } = await context.params
  const upload = await asMember((tx, companyId) => readUpload(tx, companyId, id))
  if (!upload) return new Response("That upload isn't in your company.", { status: 404 })
  if (!upload.storagePath) {
    const why = upload.originalDeletedAt ? "Original files are deleted after 90 days. The values stay in use." : "This file held one row per person, so only its team totals were kept."
    return new Response(why, { status: 404 })
  }
  const link = await downloadLink(upload.storagePath, upload.fileName)
  if (!link) return new Response("The original file is no longer kept.", { status: 404 })
  await audit("data.downloaded", upload.fileName, {})
  return Response.redirect(link, 302)
}

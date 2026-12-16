import { audit, currentAccess, getStudy } from "@/lib/store"
import { workbookBuffer } from "@/lib/workbook"

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const study = await getStudy(id)
  // getStudy reads through row-level security: only the company's members (or anyone, for the Sample company) get a study.
  if (!study) return new Response("Not found", { status: 404 })
  if (!(await currentAccess()).sample) await audit("study.exported", study.name, { file: "calculations" })
  const bytes = await workbookBuffer(study)
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const name = `${study.company}-${study.name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}-calculations.xlsx"`,
    },
  })
}

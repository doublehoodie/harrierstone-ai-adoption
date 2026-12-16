import { SOURCE_SPECS, isSource, templateCsv } from "@/lib/ingest"
import { templateWorkbook } from "@/lib/read-table"

/** Empty templates: /data/templates/usage.csv or /data/templates/usage.xlsx. They hold column names only, no data. */
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params
  const match = file.match(/^([a-z]+)\.(csv|xlsx)$/)
  if (!match || !isSource(match[1])) return new Response("Not found", { status: 404 })
  const source = match[1]
  const name = `harrierstone-${SOURCE_SPECS[source].label.toLowerCase().replace(/[^a-z]+/g, "-")}-template.${match[2]}`
  if (match[2] === "csv") {
    return new Response(templateCsv(source), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
    })
  }
  const bytes = await templateWorkbook(source)
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  })
}

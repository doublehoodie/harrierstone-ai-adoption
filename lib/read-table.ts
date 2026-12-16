import ExcelJS from "exceljs"
import { csvMatrix } from "./csv"
import { SOURCE_SPECS, templateHeaders, type RawTable } from "./ingest"
import type { Source } from "../db/schema"

/** Files larger than this are refused before they are read. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const MAX_ROWS = 100_000

export type ReadResult = { ok: true; table: RawTable } | { ok: false; error: string }

export function fileKind(fileName: string): "csv" | "xlsx" | null {
  const lower = fileName.toLowerCase()
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) return "csv"
  if (lower.endsWith(".xlsx")) return "xlsx"
  return null
}

/** Reads a CSV or Excel file (first sheet) into a header row and data rows. Blank rows are skipped. */
export async function readTable(fileName: string, bytes: Uint8Array): Promise<ReadResult> {
  const kind = fileKind(fileName)
  if (!kind) {
    if (fileName.toLowerCase().endsWith(".xls")) return { ok: false, error: "Older .xls files can't be read. Save it as .xlsx or .csv and upload it again." }
    return { ok: false, error: "Upload a .csv or .xlsx file." }
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, error: "The file is larger than 20 MB. Split it by month and upload each part." }
  let matrix: string[][]
  if (kind === "csv") {
    matrix = csvMatrix(new TextDecoder("utf-8").decode(bytes))
  } else {
    try {
      matrix = await excelMatrix(bytes)
    } catch {
      return { ok: false, error: "This Excel file couldn't be opened. Save it again as .xlsx or .csv and upload it." }
    }
  }
  const [head, ...rest] = matrix
  const headers = (head ?? []).map((value) => value.trim())
  if (headers.length === 0 || headers.every((value) => value === "")) return { ok: false, error: "The file is empty. The first row should hold the column names." }
  const blank = headers.findIndex((value) => value === "")
  if (blank >= 0 && rest.some((row) => (row[blank] ?? "").trim() !== "")) {
    return { ok: false, error: `Column ${blank + 1} has values but no name in the first row. Add a column name and upload it again.` }
  }
  const seen = new Set<string>()
  for (const header of headers) {
    if (!header) continue
    if (seen.has(header)) return { ok: false, error: `Two columns are both called "${header}". Rename one and upload it again.` }
    seen.add(header)
  }
  const rows = rest.filter((row) => row.some((value) => value.trim() !== ""))
  if (rows.length > MAX_ROWS) return { ok: false, error: `The file has more than ${MAX_ROWS.toLocaleString("en-US")} rows. Split it by month and upload each part.` }
  return { ok: true, table: { headers, rows } }
}

async function excelMatrix(bytes: Uint8Array): Promise<string[][]> {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer)
  const sheet = book.worksheets[0]
  if (!sheet) return []
  const matrix: string[][] = []
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: string[] = []
    for (let column = 1; column <= sheet.columnCount; column++) cells.push(cellText(row.getCell(column).value))
    matrix[rowNumber - 1] = cells
  })
  return Array.from(matrix, (row) => row ?? [])
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return ""
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "string") return value
  if (typeof value === "object") {
    if ("result" in value) return cellText((value as { result?: ExcelJS.CellValue }).result ?? null)
    if ("richText" in value) return (value as ExcelJS.CellRichTextValue).richText.map((part) => part.text).join("")
    if ("text" in value) return String((value as { text: unknown }).text)
  }
  return ""
}

/** The Excel template: the header row on the first sheet, and what each column means on a second sheet. */
export async function templateWorkbook(source: Source): Promise<Uint8Array> {
  const spec = SOURCE_SPECS[source]
  const book = new ExcelJS.Workbook()
  book.creator = "HarrierStone"
  const sheet = book.addWorksheet(spec.label)
  sheet.addRow(templateHeaders(source))
  sheet.getRow(1).font = { bold: true }
  sheet.columns.forEach((column) => {
    column.width = 22
  })
  const help = book.addWorksheet("How to fill it in")
  help.columns = [{ width: 24 }, { width: 12 }, { width: 100 }]
  help.addRow(["Column", "Needed", "What goes in it"]).font = { bold: true }
  for (const field of spec.fields) {
    if (field.kind === "person") continue
    help.addRow([field.aliases[0] ?? field.key, field.required ? "Yes" : "No", field.help])
  }
  help.addRow([])
  help.addRow(["", "", "Use team totals, one row per week and team. Don't include names or email addresses."])
  const buffer = await book.xlsx.writeBuffer()
  return new Uint8Array(buffer as ArrayBuffer)
}

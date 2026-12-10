import { SOURCES } from "./connectors"
import type { ChainNode, NodeSource, Study } from "./types"
import type { Connection } from "./workspace"

/** Short label drawn on the node face. */
const FACE: Record<string, string> = {
  "csv-org": "CSV",
  "csv-usage": "CSV",
  "csv-outcomes": "CSV",
  "csv-spend": "CSV",
  chatgpt: "ChatGPT",
  claude: "Claude",
  "copilot-m365": "Microsoft 365",
  gemini: "Gemini",
  "github-copilot": "GitHub Copilot",
  cursor: "Cursor",
  "claude-code": "Claude Code",
  github: "GitHub",
  jira: "Jira",
  tickets: "Ticketing",
  ats: "Applicant tracking",
  crm: "CRM",
  hris: "HR system",
  billing: "Billing",
}

/** Names shown in the Source dropdown. */
const OPTION: Record<string, string> = {
  chatgpt: "ChatGPT Enterprise",
  claude: "Claude",
  "copilot-m365": "Microsoft 365 Copilot",
  gemini: "Gemini",
  "github-copilot": "GitHub Copilot",
  cursor: "Cursor",
  "claude-code": "Claude Code",
  github: "GitHub",
  jira: "Jira",
  tickets: "Ticketing",
  ats: "Applicant tracking",
  crm: "CRM",
  hris: "HR system",
  billing: "Billing",
  "csv-org": "Org CSV",
  "csv-usage": "Usage CSV",
  "csv-outcomes": "Outcome CSV",
  "csv-spend": "Spend CSV",
}

const KIND_ADAPTERS: Partial<Record<ChainNode["kind"], string[]>> = {
  investment: ["billing", "csv-spend"],
  people: ["hris", "csv-org"],
  use: ["chatgpt", "claude", "copilot-m365", "gemini", "github-copilot", "cursor", "claude-code", "csv-usage"],
  outcome: ["github", "jira", "tickets", "ats", "crm", "hris", "csv-outcomes"],
}

export function sourceOptionLabel(adapterId: string): string {
  return OPTION[adapterId] ?? SOURCES.find((source) => source.id === adapterId)?.name ?? adapterId
}

export function sourceFaceLabel(study: Study, node: ChainNode): string {
  if (node.source?.adapterId) {
    if (node.source.csv) return "CSV"
    return FACE[node.source.adapterId] ?? sourceOptionLabel(node.source.adapterId)
  }
  const origin =
    node.kind === "people" ? study.origin.org : node.kind === "use" || node.kind === "investment" ? study.origin.usage : node.kind === "outcome" ? study.origin.outcomes : "none"
  if (origin === "upload") return "CSV"
  if (origin === "synthetic") return "Sample data"
  return "No source"
}

export function nodeNeedsSource(node: ChainNode): boolean {
  return node.kind === "use" || node.kind === "outcome"
}

/** A required source is missing when nothing is chosen and no file or sample is already on the study. */
export function nodeHasSource(study: Study, node: ChainNode): boolean {
  if (!nodeNeedsSource(node)) return true
  if (node.source?.adapterId) return true
  if (node.kind === "use") return study.origin.usage !== "none" || study.usage.length > 0
  return study.origin.outcomes !== "none" || study.outcomes.some((point) => point.metricId === node.metricId)
}

export function sourceChoices(kind: ChainNode["kind"]): { id: string; label: string; csv: boolean }[] {
  const ids = KIND_ADAPTERS[kind] ?? []
  return ids.map((id) => ({
    id,
    label: sourceOptionLabel(id),
    csv: id.startsWith("csv-"),
  }))
}

/** Connected accounts of this kind, plus the CSV choice. Unconnected accounts stay in Settings. */
export function selectableSources(
  kind: ChainNode["kind"],
  connections: Record<string, Connection>,
): { id: string; label: string; csv: boolean }[] {
  return sourceChoices(kind).filter((choice) => choice.csv || connections[choice.id]?.connected)
}

export function sourceValue(source: NodeSource | undefined): string {
  if (!source?.adapterId) return ""
  return source.adapterId
}

export function sourceFromChoice(adapterId: string): NodeSource | null {
  if (!adapterId) return null
  const csv = adapterId.startsWith("csv-")
  return csv ? { adapterId, csv: true } : { adapterId, connectionId: adapterId }
}

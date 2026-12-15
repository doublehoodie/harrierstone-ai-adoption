import { SOURCES } from "./connectors"
import type { ChainNode, NodeSource, Study } from "./types"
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
    if (node.source.csv || node.source.adapterId.startsWith("csv-")) return "CSV"
    return FACE[node.source.adapterId] ?? sourceOptionLabel(node.source.adapterId)
  }
  const origin =
    node.kind === "people" ? study.origin.org : node.kind === "use" || node.kind === "investment" ? study.origin.usage : node.kind === "outcome" ? study.origin.outcomes : "none"
  if (origin === "upload") return "CSV"
  if (nodeNeedsSource(node) && !nodeHasSource(study, node)) return "No source yet"
  return ""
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

/** The source drawn on a block. A chosen account or an uploaded file counts. Sample rows do not. */
export function canvasSource(study: Study, node: ChainNode): { filled: boolean; label: string } | null {
  if (sourceChoices(node.kind).length === 0) return null
  if (node.source?.adapterId) return { filled: true, label: sourceFaceLabel(study, node) }
  const origin =
    node.kind === "people" ? study.origin.org : node.kind === "use" || node.kind === "investment" ? study.origin.usage : node.kind === "outcome" ? study.origin.outcomes : "none"
  if (origin === "upload") return { filled: true, label: "CSV" }
  return { filled: false, label: "" }
}

/** The source drawn on a group, from the blocks inside it. */
export function groupSourceFace(study: Study, group: { childIds: string[] }): { filled: boolean; label: string } | null {
  const faces = group.childIds.flatMap((id) => {
    const node = study.graph.nodes.find((item) => item.id === id)
    if (!node) return []
    const face = canvasSource(study, node)
    return face ? [face] : []
  })
  if (faces.length === 0) return null
  const labels = [...new Set(faces.map((face) => face.label).filter((label) => label.length > 0))]
  const label = labels.length > 1 ? "Several sources" : (labels[0] ?? "")
  return { filled: faces.every((face) => face.filled), label }
}

export function sourceValue(source: NodeSource | undefined): string {
  if (!source?.adapterId) return ""
  return source.adapterId
}

export function sourceFromChoice(adapterId: string, target?: string): NodeSource | null {
  if (!adapterId) return null
  const csv = adapterId.startsWith("csv-")
  if (csv) return { adapterId, csv: true }
  const trimmed = target?.trim()
  return { adapterId, connectionId: adapterId, target: trimmed || undefined }
}

export interface ConnectSpec {
  accountLabel: string
  credentialLabel: string
  targetLabel?: string
  targetPlaceholder?: string
}

const CONNECT: Record<string, ConnectSpec> = {
  github: { accountLabel: "Account name", credentialLabel: "Read-only token", targetLabel: "Org and repos", targetPlaceholder: "acme/platform, acme/app" },
  jira: { accountLabel: "Site address", credentialLabel: "API token", targetLabel: "Org and project", targetPlaceholder: "acme / Platform" },
  tickets: { accountLabel: "Account name", credentialLabel: "API key", targetLabel: "Queue", targetPlaceholder: "Tier 1" },
  ats: { accountLabel: "Account name", credentialLabel: "API key", targetLabel: "Requisition type", targetPlaceholder: "Engineering" },
  crm: { accountLabel: "Account name", credentialLabel: "API key", targetLabel: "Pipeline", targetPlaceholder: "New business" },
  hris: { accountLabel: "Account name", credentialLabel: "API key" },
  billing: { accountLabel: "Account name", credentialLabel: "API key" },
  chatgpt: { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  claude: { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  "copilot-m365": { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  gemini: { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  "github-copilot": { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  cursor: { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
  "claude-code": { accountLabel: "Account name", credentialLabel: "Admin key", targetLabel: "Workspace", targetPlaceholder: "Workspace name" },
}

export function connectSpec(adapterId: string): ConnectSpec {
  return CONNECT[adapterId] ?? { accountLabel: "Account name", credentialLabel: "Admin key" }
}

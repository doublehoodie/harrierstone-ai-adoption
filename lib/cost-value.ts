import { sourceAdapter } from "./connectors"
import type { ChainNode, FunctionId, InvestmentCostLine, Study, ValueConversion } from "./types"
import { annualCost } from "./renewals"
import type { PortfolioInvestment, Workspace } from "./workspace"

const LICENSE_SOURCES = new Set(["zylo", "productiv", "netsuite", "sap", "workday-financials", "billing", "csv-spend"])
const USAGE_SOURCES = new Set(["aws", "azure", "gcp-billing", "openai-api", "anthropic-api", "claude", "claude-code", "cursor", "cloudzero"])

/** Licenses come from a contract or a spend tracker. Usage comes from a vendor cost API or a cloud bill. */
export function costBucket(adapterId: string): "licenses" | "usage" | null {
  const source = sourceAdapter(adapterId)
  if (!source) return null
  if (source.method === "contract" || LICENSE_SOURCES.has(adapterId)) return "licenses"
  if (source.method === "warehouse" || USAGE_SOURCES.has(adapterId)) return "usage"
  if (source.category === "spend") return "usage"
  return null
}

export function contractAnnual(pricePerSeatMonth: number, seats: number): number {
  if (!Number.isFinite(pricePerSeatMonth) || !Number.isFinite(seats) || pricePerSeatMonth < 0 || seats < 0) return 0
  return Math.round(pricePerSeatMonth * seats * 12)
}

export function weeklyFromAnnual(annual: number): number {
  if (!Number.isFinite(annual) || annual <= 0) return 0
  return Math.round(annual / 52)
}

export function costLineAnnual(node: ChainNode, kind: InvestmentCostLine["kind"]): number {
  return node.costLines?.find((line) => line.kind === kind)?.annual ?? 0
}

export function costLineSource(node: ChainNode, kind: InvestmentCostLine["kind"]): string | undefined {
  return node.costLines?.find((line) => line.kind === kind)?.sourceId
}

export function totalAnnual(node: ChainNode): number {
  if (node.costLines && node.costLines.length > 0) return node.costLines.reduce((sum, line) => sum + (line.annual || 0), 0)
  return node.annualCost ?? 0
}

export function upsertCostLine(node: ChainNode, kind: InvestmentCostLine["kind"], annual: number, sourceId?: string): void {
  const lines = [...(node.costLines ?? [])]
  const index = lines.findIndex((line) => line.kind === kind)
  const current = index >= 0 ? lines[index] : undefined
  const next: InvestmentCostLine = {
    kind,
    annual,
    sourceId: sourceId ?? current?.sourceId,
  }
  if (index >= 0) lines[index] = next
  else lines.push(next)
  node.costLines = lines
  node.annualCost = lines.reduce((sum, line) => sum + line.annual, 0)
}

/** Point a cost line at a source. A contract also writes the annual license cost. */
export function attachCostSource(node: ChainNode, adapterId: string, annual?: number): void {
  const kind = costBucket(adapterId)
  if (!kind) return
  const current = costLineAnnual(node, kind)
  upsertCostLine(node, kind, annual ?? current, adapterId)
}

/** A contract's renewal date fills the portfolio renewal for this tool. */
export function applyContractRenewal(workspace: Workspace, study: Study, renewalDate: string, annual: number, seats: number): PortfolioInvestment | null {
  const investment = study.portfolioInvestmentId
    ? workspace.investments.find((item) => item.id === study.portfolioInvestmentId) ?? null
    : workspace.investments.find((item) => item.tool === study.tool) ?? null
  if (!investment || !renewalDate) return null
  investment.renewalDate = renewalDate
  if (seats > 0) investment.seats = seats
  if (annual > 0) {
    investment.billing = { amount: annual, basis: "total", period: "year" }
    investment.costAnnual = annualCost(investment.billing, investment.seats)
  }
  return investment
}

export function loadedHourly(weeklyLoadedCost: number): number | null {
  if (!Number.isFinite(weeklyLoadedCost) || weeklyLoadedCost <= 0) return null
  return Math.round((weeklyLoadedCost / 40) * 100) / 100
}

/** Support budget divided by tickets. Both numbers come from finance. */
export function ticketCost(budget: number, tickets: number): number | null {
  if (!Number.isFinite(budget) || !Number.isFinite(tickets) || budget <= 0 || tickets <= 0) return null
  return Math.round((budget / tickets) * 100) / 100
}

/** Average deal size times margin. Margin is a fraction, such as 0.2. */
export function dealRevenue(dealSize: number, margin: number): number | null {
  if (!Number.isFinite(dealSize) || !Number.isFinite(margin) || dealSize <= 0 || margin <= 0 || margin > 1) return null
  return Math.round(dealSize * margin * 100) / 100
}

export interface RateSuggestion {
  id: "hour" | "ticket" | "deal"
  label: string
  detail: string
  unit: string
}

export function rateSuggestions(functionId: FunctionId): RateSuggestion[] {
  const hour: RateSuggestion = {
    id: "hour",
    label: "Loaded cost per hour",
    detail: "An average for the role, from weekly loaded cost divided by 40. Not a person's pay.",
    unit: "hour",
  }
  if (functionId === "support") {
    return [hour, { id: "ticket", label: "Cost per ticket", detail: "Support budget divided by tickets.", unit: "ticket" }]
  }
  if (functionId === "sales") {
    return [hour, { id: "deal", label: "Revenue per deal", detail: "Average deal size times margin.", unit: "deal" }]
  }
  return [hour]
}

type Rate = Extract<ValueConversion, { kind: "rate" }>

export function approvalLabel(rate: Rate): string | null {
  if (rate.approval === "approved" && rate.owner.trim() && rate.date) {
    return `Approved by ${rate.owner.trim()} on ${rate.date.slice(0, 10)}`
  }
  if (rate.approval === "pending") return "Not yet approved"
  if (rate.isDefault || rate.approval === "default") return "Default, not approved by finance"
  return null
}

/** A default rate keeps the study moving. It stays labeled until finance approves it. */
export function rateBlocksChain(rate: Rate): boolean {
  if (rate.isDefault || rate.approval === "default" || rate.approval === "pending" || rate.approval === "approved") return false
  return !rate.source.trim() || !rate.owner.trim()
}

export function defaultRate(weeklyLoadedCost: number, date: string): Rate | null {
  const amount = loadedHourly(weeklyLoadedCost)
  if (amount == null) return null
  return {
    kind: "rate",
    amount,
    unit: "hour",
    source: "Loaded cost per hour by role",
    date,
    owner: "",
    isDefault: true,
    approval: "default",
    overrides: [],
  }
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

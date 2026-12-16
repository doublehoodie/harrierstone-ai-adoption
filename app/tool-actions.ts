"use server"

import { randomBytes, randomUUID } from "crypto"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { parseDate, todayInZone } from "@/lib/dates"
import { annualCost } from "@/lib/renewals"
import type { ActionResult } from "@/lib/result"
import { audit, getWorkspace, guard, listStudies, saveWorkspace } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { FunctionId, InvestmentKind } from "@/lib/types"
import type { BillingBasis, BillingPeriod, PortfolioInvestment, ToolBilling } from "@/lib/workspace"

const KINDS: InvestmentKind[] = ["seats", "agent", "training", "mixed"]

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim()
}

function safeReturn(value: string): string {
  if ((!value.startsWith("/rollouts") && !value.startsWith("/renewals")) || value.startsWith("//") || value.includes("\\")) {
    return "/rollouts"
  }
  return value
}

function refreshTools() {
  revalidatePath("/rollouts")
  revalidatePath("/renewals")
  revalidatePath("/baseline")
}

export async function saveTool(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const denied = await guard("tool.edit")
  if (denied) return denied
  const intent = text(formData, "intent") || "save"
  const back = safeReturn(text(formData, "returnTo"))
  const workspace = await getWorkspace()
  const today = todayInZone(workspace.timeZone)
  const id = text(formData, "id")
  const existing = id ? workspace.investments.find((item) => item.id === id) : undefined

  if (intent === "stop" || intent === "remove" || intent === "resume") {
    if (!existing) return { ok: false, error: "That tool is not in the portfolio." }
    if (intent === "stop") {
      existing.endsOn = today
    } else if (intent === "resume") {
      existing.endsOn = null
    } else {
      if (text(formData, "confirm") !== existing.tool.trim()) return { ok: false, error: `Type ${existing.tool} to confirm.` }
      const studies = await listStudies()
      const linked = Boolean(existing.studyId) || studies.some((study) => study.portfolioInvestmentId === existing.id)
      if (linked) {
        existing.archived = true
        if (!existing.endsOn) existing.endsOn = today
      } else {
        workspace.investments = workspace.investments.filter((item) => item.id !== existing.id)
      }
    }
    await saveWorkspace(workspace)
    await audit(intent === "remove" ? "tool.removed" : intent === "stop" ? "tool.renewals_stopped" : "tool.renewals_resumed", existing.tool)
    refreshTools()
    redirect(back)
  }

  const tool = text(formData, "tool")
  const vendor = text(formData, "vendor")
  const owner = text(formData, "owner")
  const kind = text(formData, "kind")
  const functionId = text(formData, "functionId")
  if (!tool) return { ok: false, error: "Name the tool." }
  if (!vendor) return { ok: false, error: "Name the vendor." }
  if (!owner) return { ok: false, error: "Name the owner." }
  if (!KINDS.includes(kind as InvestmentKind)) return { ok: false, error: "Choose a type." }
  if (!(functionId in FUNCTION_LABEL)) return { ok: false, error: "Choose a function." }
  const seats = Number(text(formData, "seats") || "0")
  if (!Number.isFinite(seats) || seats < 0) return { ok: false, error: "Enter the number of seats." }
  const amount = Number(text(formData, "amount"))
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: "Enter the billing amount." }
  const basis = text(formData, "basis")
  const period = text(formData, "period")
  if (basis !== "seat" && basis !== "total") return { ok: false, error: "Say whether the amount is per seat or the total." }
  if (period !== "month" && period !== "year" && period !== "once") return { ok: false, error: "Choose how often the amount is billed." }
  const renewalDate = parseDate(text(formData, "renewalDate"))
  if (!renewalDate) return { ok: false, error: "Enter the next renewal date." }
  const repeat = text(formData, "repeat")
  let renewsEveryMonths: number | null
  if (repeat === "none") renewsEveryMonths = null
  else if (repeat === "1" || repeat === "3" || repeat === "12") renewsEveryMonths = Number(repeat)
  else if (repeat === "custom") {
    const months = Number(text(formData, "repeatMonths"))
    if (!Number.isInteger(months) || months < 1 || months > 120) return { ok: false, error: "Enter how many months between renewals." }
    renewsEveryMonths = months
  } else return { ok: false, error: "Choose how the renewal repeats." }
  const noticeRaw = text(formData, "noticeDays")
  let noticeDays: number | null = null
  if (noticeRaw) {
    const notice = Number(noticeRaw)
    if (!Number.isInteger(notice) || notice < 0 || notice > 365) return { ok: false, error: "Enter the notice period in days, or leave it blank." }
    noticeDays = notice
  }

  const billing: ToolBilling = { amount, basis: basis as BillingBasis, period: period as BillingPeriod }
  const next: PortfolioInvestment = {
    id: existing?.id ?? randomUUID(),
    name: existing && existing.name !== existing.tool ? existing.name : tool,
    tool,
    vendor,
    kind: kind as InvestmentKind,
    functionId: functionId as FunctionId,
    seats: Math.round(seats),
    billing,
    costAnnual: annualCost(billing, Math.round(seats)),
    renewalDate,
    renewsEveryMonths,
    endsOn: existing?.endsOn ?? null,
    noticeDays,
    autoRenews: formData.get("autoRenews") === "yes",
    archived: false,
    owner,
    goLiveDate: existing?.goLiveDate || today,
    rolloutTeamIds: existing?.rolloutTeamIds ?? [],
    waitingTeamIds: existing?.waitingTeamIds ?? [],
    useThreshold: existing?.useThreshold ?? 0.5,
    spendYtd: existing?.spendYtd ?? 0,
    studyId: existing?.studyId ?? null,
  }
  if (existing) {
    const index = workspace.investments.findIndex((item) => item.id === existing.id)
    workspace.investments[index] = next
  } else workspace.investments.push(next)
  await saveWorkspace(workspace)
  refreshTools()
  if (!existing && back.startsWith("/rollouts")) {
    const url = new URL(back, "http://local")
    url.searchParams.set("investment", next.id)
    redirect(`${url.pathname}${url.search}`)
  }
  redirect(back)
}

export async function enableCalendarFeed(): Promise<void> {
  if (await guard("company.settings")) return
  const workspace = await getWorkspace()
  if (!workspace.calendarToken) {
    workspace.calendarToken = randomBytes(32).toString("base64url")
    await saveWorkspace(workspace)
    await audit("calendar_feed.created", null)
  }
  revalidatePath("/settings")
}

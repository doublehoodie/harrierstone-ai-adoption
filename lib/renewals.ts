import { addDays } from "./dates"
import type { PortfolioInvestment, ToolBilling } from "./workspace"

/** Annual dollars from the contract's billing and seat count. */
export function annualCost(billing: ToolBilling, seats: number): number {
  const count = billing.basis === "seat" ? Math.max(0, seats) : 1
  const amount = billing.amount * count
  if (!Number.isFinite(amount) || amount < 0) return 0
  if (billing.period === "month") return Math.round(amount * 12)
  return Math.round(amount)
}

/** Move a calendar date by whole months, keeping the anchor day or the month's last day. */
export function shiftByMonths(anchor: string, months: number): string {
  const year = Number(anchor.slice(0, 4))
  const month = Number(anchor.slice(5, 7))
  const day = Number(anchor.slice(8, 10))
  const index = year * 12 + (month - 1) + months
  const nextYear = Math.floor(index / 12)
  const nextMonth = (index % 12) + 1
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate()
  const nextDay = Math.min(day, last)
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(nextDay).padStart(2, "0")}`
}

function intervalOf(tool: PortfolioInvestment): number | null {
  if (tool.renewsEveryMonths == null) return null
  const months = Math.round(Number(tool.renewsEveryMonths))
  if (!Number.isInteger(months) || months < 1) return null
  return months
}

function allowed(tool: PortfolioInvestment, date: string): boolean {
  if (tool.archived) return false
  if (!tool.renewalDate) return false
  if (tool.endsOn && date > tool.endsOn) return false
  return true
}

function occurrence(anchor: string, step: number, interval: number): string {
  return shiftByMonths(anchor, step * interval)
}

function firstStepOnOrAfter(anchor: string, interval: number, from: string): number {
  if (anchor >= from) return 0
  const anchorIndex = Number(anchor.slice(0, 4)) * 12 + Number(anchor.slice(5, 7)) - 1
  const fromIndex = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1
  let step = Math.max(0, Math.floor((fromIndex - anchorIndex) / interval) - 1)
  while (occurrence(anchor, step, interval) < from) step += 1
  return step
}

/** The next renewal on or after today. Null when the contract has ended or does not repeat and the date has passed. */
export function nextRenewal(tool: PortfolioInvestment, today: string): string | null {
  if (tool.archived || !tool.renewalDate) return null
  const interval = intervalOf(tool)
  if (interval == null) {
    return tool.renewalDate >= today && allowed(tool, tool.renewalDate) ? tool.renewalDate : null
  }
  const step = firstStepOnOrAfter(tool.renewalDate, interval, today)
  const date = occurrence(tool.renewalDate, step, interval)
  return allowed(tool, date) ? date : null
}

/** Every renewal from `from` through `to`, including both ends. */
export function renewalsBetween(tool: PortfolioInvestment, from: string, to: string): string[] {
  if (tool.archived || !tool.renewalDate || from > to) return []
  const interval = intervalOf(tool)
  if (interval == null) {
    return tool.renewalDate >= from && tool.renewalDate <= to && allowed(tool, tool.renewalDate) ? [tool.renewalDate] : []
  }
  const dates: string[] = []
  let step = firstStepOnOrAfter(tool.renewalDate, interval, from)
  for (let guard = 0; guard < 10000; guard += 1) {
    const date = occurrence(tool.renewalDate, step, interval)
    if (date > to) break
    if (date >= from && allowed(tool, date)) dates.push(date)
    step += 1
  }
  return dates
}

/** Every renewal from today through the next `months` months, soonest first. A monthly tool appears once per month until its renewals stop. */
export function upcomingRenewals(tools: PortfolioInvestment[], today: string, months = 12): { investment: PortfolioInvestment; date: string }[] {
  const until = shiftByMonths(today, months)
  return tools
    .flatMap((investment) => renewalsBetween(investment, today, until).map((date) => ({ investment, date })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.investment.tool.localeCompare(b.investment.tool))
}

/** The last day to cancel before a renewal. Null when no notice period is set. */
export function cancelBy(date: string, noticeDays: number | null): string | null {
  if (noticeDays == null || !Number.isFinite(noticeDays) || noticeDays < 0) return null
  return addDays(date, -Math.round(noticeDays))
}

export interface CalendarMark {
  investmentId: string
  tool: string
  kind: "renewal" | "cancel"
  date: string
  renewalDate: string
}

/** Renewals and cancel-by dates that fall in the range. Cancel-by can land in an earlier month than the renewal. */
export function calendarMarks(tools: PortfolioInvestment[], from: string, to: string): CalendarMark[] {
  const marks: CalendarMark[] = []
  for (const tool of tools) {
    const notice = tool.noticeDays
    const lookFrom = notice != null && notice > 0 ? addDays(from, -notice) : from
    const lookTo = notice != null && notice > 0 ? addDays(to, notice) : to
    for (const date of renewalsBetween(tool, lookFrom, lookTo)) {
      if (date >= from && date <= to) {
        marks.push({ investmentId: tool.id, tool: tool.tool, kind: "renewal", date, renewalDate: date })
      }
      const cancel = cancelBy(date, notice)
      if (cancel && cancel >= from && cancel <= to) {
        marks.push({ investmentId: tool.id, tool: tool.tool, kind: "cancel", date: cancel, renewalDate: date })
      }
    }
  }
  return marks
}

export interface FeedEvent {
  uid: string
  date: string
  summary: string
}

/** One all-day event per date for the next 24 months. Summary is the tool name plus Renewal or Cancel by. */
export function feedEvents(tools: PortfolioInvestment[], today: string): FeedEvent[] {
  const end = addDays(shiftByMonths(today, 24), -1)
  const events: FeedEvent[] = []
  for (const mark of calendarMarks(tools, today, end)) {
    events.push({
      uid: `${mark.kind}-${mark.investmentId}-${mark.date}@harrierstone`,
      date: mark.date,
      summary: mark.kind === "cancel" ? `Cancel by: ${mark.tool}` : `${mark.tool} Renewal`,
    })
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.summary.localeCompare(b.summary))
}

function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;")
}

function icsDate(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, "")
}

function icsStamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")
}

/** A calendar file. It never includes cost, seats, owners, vendors, or study results. */
export function renewalFeedIcs(tools: PortfolioInvestment[], today: string, now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HarrierStone//Renewals//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Renewals",
  ]
  for (const event of feedEvents(tools, today)) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${icsStamp(now)}`,
      `DTSTART;VALUE=DATE:${icsDate(event.date)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(event.date, 1))}`,
      `SUMMARY:${icsText(event.summary)}`,
      "END:VEVENT",
    )
  }
  lines.push("END:VCALENDAR")
  return `${lines.join("\r\n")}\r\n`
}

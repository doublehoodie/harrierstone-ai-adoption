export function parseDate(value: string): string | null {
  const trimmed = value.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!match) return null
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Calendar date in a company time zone. Renewal dates stay plain dates and do not shift. */
export function todayInZone(timeZone: string, now = new Date()): string {
  const zone = validTimeZone(timeZone) ? timeZone : "America/New_York"
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

export function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(start: string, end: string): number {
  const a = new Date(`${start}T00:00:00Z`).getTime()
  const b = new Date(`${end}T00:00:00Z`).getTime()
  return Math.round((b - a) / 86_400_000)
}

/** Monday of the week containing `iso`, in UTC. */
export function mondayOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay()
  const delta = day === 0 ? -6 : 1 - day
  return addDays(iso, delta)
}

export function weeksFrom(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i * 7))
}

/** The one display format for dates: Feb 7, 2027. */
export function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function longDate(iso: string): string {
  return shortDate(iso)
}

export type MonthDay = { iso: string; inMonth: boolean }

/** `YYYY-MM`, or null when the value is not a real month. */
export function parseMonth(value: string | undefined): { year: number; month: number } | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return { year, month }
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1))
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1 }
}

export function monthTitle(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** Weeks for a month, Sunday through Saturday. Days outside the month stay in the grid. */
export function monthWeeks(year: number, month: number): MonthDay[][] {
  const key = monthKey(year, month)
  const firstDow = new Date(`${key}-01T00:00:00Z`).getUTCDay()
  let cursor = addDays(`${key}-01`, -firstDow)
  const weeks: MonthDay[][] = []
  while (weeks.length < 6) {
    const week: MonthDay[] = []
    for (let day = 0; day < 7; day += 1) {
      week.push({ iso: cursor, inMonth: cursor.slice(0, 7) === key })
      cursor = addDays(cursor, 1)
    }
    if (weeks.length > 0 && week.every((item) => !item.inMonth)) break
    weeks.push(week)
  }
  return weeks
}

export function isPre(period: string, rollout: string): boolean {
  return period < rollout
}

export function isPost(
  period: string,
  rollout: string,
  secondWave: string | null,
  staggered: boolean,
): boolean {
  if (period < rollout) return false
  if (staggered && secondWave && period >= secondWave) return false
  return true
}

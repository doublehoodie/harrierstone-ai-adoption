import Link from "next/link"
import { Icon } from "@/components/icon"
import { RenewalEventPanel } from "@/components/renewal-event-panel"
import { RenewalMonthBar } from "@/components/renewal-month-bar"
import { ToolForm } from "@/components/tool-form"
import { monthKey, monthTitle, monthWeeks, parseMonth, shortDate, todayInZone } from "@/lib/dates"
import { calendarMarks, nextRenewal } from "@/lib/renewals"
import { getWorkspace, listStudies, shows } from "@/lib/store"
import type { PortfolioInvestment } from "@/lib/workspace"

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

export default async function RenewalsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; add?: string; edit?: string; event?: string; on?: string }>
}) {
  const params = await searchParams
  const [workspace, canTool, canStudy] = await Promise.all([getWorkspace(), shows("tool.edit"), shows("study.edit")])
  const today = todayInZone(workspace.timeZone)
  const investments = workspace.investments.filter((investment) => !investment.archived)
  const parsed = parseMonth(params.month) ?? openingMonth(investments, today)
  const { year, month } = parsed
  const key = monthKey(year, month)
  const weeks = monthWeeks(year, month)
  const visibleFrom = weeks[0][0].iso
  const visibleTo = weeks[weeks.length - 1][6].iso
  const marks = calendarMarks(investments, visibleFrom, visibleTo)
  const byDay = new Map<string, typeof marks>()
  for (const mark of marks) {
    const list = byDay.get(mark.date) ?? []
    list.push(mark)
    byDay.set(mark.date, list)
  }
  const inMonth = marks.some((mark) => mark.kind === "renewal" && mark.date.startsWith(key))
  const years = yearChoices(year, Number(today.slice(0, 4)))
  const closeHref = hrefFor(key)
  const adding = typeof params.add === "string"
  const editing = params.edit ? investments.find((investment) => investment.id === params.edit) ?? null : null
  const eventTool =
    !adding && !editing && params.event ? investments.find((investment) => investment.id === params.event) ?? null : null
  const eventDate = params.on && /^\d{4}-\d{2}-\d{2}$/.test(params.on) ? params.on : null
  const studies = eventTool ? await listStudies() : []
  const linked = eventTool
    ? studies.filter((study) => study.portfolioInvestmentId === eventTool.id || study.id === eventTool.studyId)
    : []

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Renewal calendar</h1>
          </div>
          <div className="row">
            <Link href="/rollouts" className="btn btn-ghost">
              Back to Portfolio
            </Link>
            {canTool && (
              <Link href={hrefFor(key, { add: "1" })} className="btn">
                Add tool
              </Link>
            )}
          </div>
        </div>

        <div className="baseline-scroll renewals-fit">
          <RenewalMonthBar year={year} month={month} years={years} />

          {investments.length === 0 ? (
            <div className="stack">
              <p className="text-sm text-muted">No renewals yet.</p>
              {canTool && (
                <Link className="btn" href={hrefFor(key, { add: "1" })}>
                  Add tool
                </Link>
              )}
            </div>
          ) : (
            <>
              <div className="renewal-grid">
              <table className="renewal-month" aria-label={monthTitle(year, month)}>
                <thead>
                  <tr>
                    {WEEKDAYS.map((day) => (
                      <th key={day} scope="col">
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week) => (
                    <tr key={week[0].iso}>
                      {week.map((day) => {
                        const renewals = byDay.get(day.iso) ?? []
                        const number = Number(day.iso.slice(8, 10))
                        const label = shortDate(day.iso)
                        return (
                          <td key={day.iso} className={day.inMonth ? undefined : "is-out"}>
                            <div className="renewal-day">
                            <div className="renewal-day-head">
                              <span className={day.iso === today ? "day-num is-today" : "day-num"}>{number}</span>
                              <Link
                                className="day-add"
                                href={hrefFor(key, { add: day.iso })}
                                aria-label={`Add a renewal on ${label}`}
                                title={`Add a renewal on ${label}`}
                              >
                                <Icon name="plus" size={14} />
                              </Link>
                            </div>
                            {renewals.map((mark) => (
                              <Link
                                key={`${mark.investmentId}-${mark.kind}-${mark.renewalDate}`}
                                className={mark.kind === "cancel" ? "renewal-event is-cancel" : "renewal-event"}
                                href={hrefFor(key, { event: mark.investmentId, on: mark.renewalDate })}
                              >
                                {mark.kind === "cancel" ? `Cancel by: ${mark.tool}` : mark.tool}
                              </Link>
                            ))}
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              {!inMonth && <p className="text-sm text-muted">No renewals this month.</p>}
            </>
          )}
        </div>
      </div>
      {canTool && adding && (
        <ToolForm
          renewalDate={/^\d{4}-\d{2}-\d{2}$/.test(params.add ?? "") ? params.add! : today}
          returnTo={closeHref}
          closeHref={closeHref}
        />
      )}
      {canTool && editing && <ToolForm investment={editing} renewalDate={editing.renewalDate} returnTo={closeHref} closeHref={closeHref} />}
      {eventTool && eventDate && (
        <RenewalEventPanel
          investment={eventTool}
          renewalDate={eventDate}
          studies={linked}
          closeHref={closeHref}
          editHref={canTool ? hrefFor(key, { edit: eventTool.id }) : null}
          canStartStudy={canStudy}
        />
      )}
    </div>
  )
}

function hrefFor(month: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams({ month })
  if (extra) {
    for (const [name, value] of Object.entries(extra)) params.set(name, value)
  }
  return `/renewals?${params.toString()}`
}

function yearChoices(year: number, todayYear: number): number[] {
  const min = Math.min(todayYear - 5, year)
  const max = Math.max(todayYear + 10, year)
  return Array.from({ length: max - min + 1 }, (_, index) => min + index)
}

function openingMonth(investments: PortfolioInvestment[], today: string): { year: number; month: number } {
  const upcoming = investments
    .map((investment) => nextRenewal(investment, today))
    .filter((date): date is string => Boolean(date))
    .sort()[0]
  const iso = upcoming ?? today
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) }
}

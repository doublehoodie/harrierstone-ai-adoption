"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { Icon } from "@/components/icon"
import { monthKey, shiftMonth } from "@/lib/dates"

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

export function RenewalMonthBar({ year, month, years }: { year: number; month: number; years: number[] }) {
  const router = useRouter()
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)

  function go(nextYear: number, nextMonth: number) {
    router.push(`/renewals?month=${monthKey(nextYear, nextMonth)}`)
  }

  return (
    <div className="renewal-month-bar">
      <Link className="btn btn-ghost btn-icon" href={`/renewals?month=${monthKey(previous.year, previous.month)}`} aria-label="Previous month">
        <Icon name="chevron-left" size={16} />
      </Link>
      <div className="renewal-month-picks">
        <label className="sr-only" htmlFor="renewal-month">
          Month
        </label>
        <select
          id="renewal-month"
          className="renewal-pick"
          value={month}
          onChange={(event) => go(year, Number(event.target.value))}
        >
          {MONTHS.map((name, index) => (
            <option key={name} value={index + 1}>
              {name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="renewal-year">
          Year
        </label>
        <select
          id="renewal-year"
          className="renewal-pick"
          value={year}
          onChange={(event) => go(Number(event.target.value), month)}
        >
          {years.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>
      <Link className="btn btn-ghost btn-icon" href={`/renewals?month=${monthKey(next.year, next.month)}`} aria-label="Next month">
        <Icon name="chevron-right" size={16} />
      </Link>
    </div>
  )
}

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { monthKey, monthWeeks, parseMonth, shiftMonth } from "./dates"

describe("renewal month", () => {
  it("starts January 2027 on the Sunday before Friday the 1st", () => {
    const weeks = monthWeeks(2027, 1)
    assert.equal(weeks[0][0].iso, "2026-12-27")
    assert.equal(weeks[0][5].iso, "2027-01-01")
    assert.equal(weeks[0][5].inMonth, true)
    assert.equal(weeks[0][0].inMonth, false)
    assert.ok(weeks.flat().some((day) => day.iso === "2027-01-14" && day.inMonth))
    assert.ok(weeks.every((week) => week.length === 7))
  })

  it("moves a month without skipping a year boundary", () => {
    assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 })
    assert.deepEqual(shiftMonth(2027, 1, -1), { year: 2026, month: 12 })
    assert.equal(monthKey(2027, 1), "2027-01")
  })

  it("rejects a month that is not YYYY-MM", () => {
    assert.equal(parseMonth(undefined), null)
    assert.equal(parseMonth("2027-13"), null)
    assert.deepEqual(parseMonth("2027-01"), { year: 2027, month: 1 })
  })
})

import { daysBetween } from "./dates"
import { MAX_RESEMBLANCE, MAX_SPLITS, MAX_SPLIT_SHARE, MIN_SPLITS } from "./method"

/*
 * The arithmetic behind a reading. Nothing here knows about studies, so every step can be checked by hand
 * (known-answers.test.ts) and repeated in the calculations workbook. docs/METHOD.md explains each choice.
 */

export interface WeekMean {
  period: string
  value: number
  /** Sum of n on the rows that entered this week. */
  weight: number
}

export interface Fit {
  preT: number | null
  postT: number | null
  preC: number | null
  postC: number | null
  /** Average weekly gap (Gets it first minus Waits), or the level itself when no group waits. */
  preGap: number | null
  postGap: number | null
  did: number | null
  varPre: number | null
  varPost: number | null
  /** How much a week resembles the week before it: 0 is not at all. */
  resemblance: number | null
  /** What resemblance does to the variance: (1 + r) / (1 - r). */
  inflation: number | null
  se: number | null
  df: number | null
  tCrit: number | null
  ciLow: number | null
  ciHigh: number | null
  nPre: number
  nPost: number
}

export const T_TABLE: readonly (readonly [df: number, t95: number, t80: number])[] = [
  [1, 12.71, 1.376],
  [2, 4.3, 1.061],
  [3, 3.18, 0.978],
  [4, 2.78, 0.941],
  [5, 2.57, 0.92],
  [6, 2.45, 0.906],
  [8, 2.31, 0.889],
  [10, 2.23, 0.879],
  [12, 2.18, 0.873],
  [15, 2.13, 0.866],
  [20, 2.09, 0.86],
  [30, 2.04, 0.854],
  [60, 2.0, 0.848],
  [120, 1.98, 0.845],
]

/** The table row at or below df. Stepping down makes the range slightly wider, never narrower. */
export function tRow(df: number): readonly [number, number, number] {
  let row = T_TABLE[0]
  for (const next of T_TABLE) if (df >= next[0]) row = next
  return row
}

export function avg(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function sampleVar(values: number[]): number {
  if (values.length < 2) return 0
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1)
}

/** Weeks both groups have, side by side. With no comparison, every week of Gets it first. */
function pair(t: WeekMean[], c: WeekMean[], comparison: boolean): { period: string; t: number; c: number | null; gap: number }[] {
  if (!comparison) return t.map((week) => ({ period: week.period, t: week.value, c: null, gap: week.value }))
  const held = new Map(c.map((week) => [week.period, week.value]))
  return t.flatMap((week) => {
    const other = held.get(week.period)
    return other == null ? [] : [{ period: week.period, t: week.value, c: other, gap: week.value - other }]
  })
}

/**
 * How much neighbouring weeks resemble each other, from each block's distance to its own average.
 * Short series understate this by about 2/weeks, so that is added back. Never negative: weeks that
 * alternate don't earn a narrower range.
 */
export function resemblanceOf(blocks: { period: string; gap: number }[][]): number {
  let products = 0
  let squares = 0
  let weeks = 0
  for (const block of blocks) {
    const mean = avg(block.map((week) => week.gap)) ?? 0
    weeks += block.length
    block.forEach((week, index) => {
      const off = week.gap - mean
      squares += off * off
      const before = block[index - 1]
      if (before && daysBetween(before.period, week.period) === 7) products += off * (before.gap - mean)
    })
  }
  if (squares <= 0 || weeks === 0) return 0
  return Math.min(MAX_RESEMBLANCE, Math.max(0, products / squares + 2 / weeks))
}

export function fitWeeks(tPre: WeekMean[], tPost: WeekMean[], cPre: WeekMean[], cPost: WeekMean[], comparison: boolean): Fit {
  const pre = pair(tPre, cPre, comparison)
  const post = pair(tPost, cPost, comparison)
  const controls = (rows: typeof pre) => avg(rows.flatMap((row) => (row.c == null ? [] : [row.c])))
  const fit: Fit = {
    preT: avg(pre.map((row) => row.t)),
    postT: avg(post.map((row) => row.t)),
    preC: controls(pre),
    postC: controls(post),
    preGap: avg(pre.map((row) => row.gap)),
    postGap: avg(post.map((row) => row.gap)),
    did: null,
    varPre: null,
    varPost: null,
    resemblance: null,
    inflation: null,
    se: null,
    df: null,
    tCrit: null,
    ciLow: null,
    ciHigh: null,
    nPre: pre.length,
    nPost: post.length,
  }
  if (fit.preGap == null || fit.postGap == null || pre.length < 2 || post.length < 2) return fit
  const did = fit.postGap - fit.preGap
  const varPre = sampleVar(pre.map((row) => row.gap))
  const varPost = sampleVar(post.map((row) => row.gap))
  const resemblance = resemblanceOf([pre, post])
  const inflation = (1 + resemblance) / (1 - resemblance)
  const a = varPre / pre.length
  const b = varPost / post.length
  const se = Math.sqrt((a + b) * inflation)
  const spread = (a * a) / (pre.length - 1) + (b * b) / (post.length - 1)
  const welch = spread > 0 ? (a + b) ** 2 / spread : pre.length + post.length - 2
  const df = Math.max(1, welch / inflation)
  const tCrit = tRow(df)[1]
  return { ...fit, did, varPre, varPost, resemblance, inflation, se, df, tCrit, ciLow: did - tCrit * se, ciHigh: did + tCrit * se }
}

/**
 * The smallest true change a study would detect four times in five, from the spread of the weekly gap
 * before go-live. Uses planned weeks until real ones are in.
 */
export function detectableChange(preGaps: { period: string; gap: number }[], weeksPost: number): number | null {
  if (preGaps.length < 2 || weeksPost < 2) return null
  const spread = Math.sqrt(sampleVar(preGaps.map((week) => week.gap)))
  const resemblance = resemblanceOf([preGaps])
  const inflation = (1 + resemblance) / (1 - resemblance)
  const se = spread * Math.sqrt((1 / preGaps.length + 1 / weeksPost) * inflation)
  // Only the weeks before go-live measure the spread, so only they count toward how well it is known.
  const [, t95, t80] = tRow(Math.max(1, (preGaps.length - 1) / inflation))
  return (t95 + t80) * se
}

export interface TeamWeeks {
  id: string
  name: string
  treated: boolean
  /** One entry per week in the window: the team's value and its n, or null when it has no usable row. */
  pre: ({ value: number; n: number } | null)[]
  post: ({ value: number; n: number } | null)[]
}

export interface Split {
  first: string[]
  change: number
  actual: boolean
  atLeastAsLarge: boolean
}

export interface Reshuffle {
  /** Ways to split the teams that were compared, the real one included. */
  splits: number
  possible: number
  atLeastAsLarge: number
  share: number
  /** False when there are too few ways to split the teams for the check to mean anything. */
  enough: boolean
  passed: boolean | null
  rows: Split[]
}

/**
 * Tries other ways the same teams could have been split, with the same number going first, and counts how
 * many show a change at least as large in the same direction.
 */
export function reshuffle(teams: TeamWeeks[], floor: number): Reshuffle | null {
  const k = teams.filter((team) => team.treated).length
  if (k === 0 || k === teams.length) return null
  const actual = teams.map((team) => team.treated)
  const observed = changeFor(teams, actual, floor)
  if (observed == null) return null
  const possible = choose(teams.length, k)
  const picks = possible <= MAX_SPLITS ? combinations(teams.length, k) : drawn(teams.length, k, actual)
  const tolerance = Math.max(1e-9, Math.abs(observed) * 1e-9)
  const rows: Split[] = []
  for (const pick of picks) {
    const change = changeFor(teams, pick, floor)
    if (change == null) continue
    rows.push({
      first: teams.filter((_, index) => pick[index]).map((team) => team.name),
      change,
      actual: pick.every((value, index) => value === actual[index]),
      atLeastAsLarge: observed >= 0 ? change >= observed - tolerance : change <= observed + tolerance,
    })
  }
  const atLeastAsLarge = rows.filter((row) => row.atLeastAsLarge).length
  const share = atLeastAsLarge / rows.length
  const enough = rows.length >= MIN_SPLITS
  return { splits: rows.length, possible, atLeastAsLarge, share, enough, passed: enough ? share <= MAX_SPLIT_SHARE : null, rows }
}

function changeFor(teams: TeamWeeks[], pick: boolean[], floor: number): number | null {
  const before = averageGap(teams, pick, "pre", floor)
  const after = averageGap(teams, pick, "post", floor)
  return before == null || after == null ? null : after - before
}

function averageGap(teams: TeamWeeks[], pick: boolean[], phase: "pre" | "post", floor: number): number | null {
  let total = 0
  let weeks = 0
  for (let week = 0; week < teams[0][phase].length; week++) {
    let num = 0
    let den = 0
    let heldNum = 0
    let heldDen = 0
    teams.forEach((team, index) => {
      const cell = team[phase][week]
      if (!cell) return
      if (pick[index]) {
        num += cell.value * cell.n
        den += cell.n
      } else {
        heldNum += cell.value * cell.n
        heldDen += cell.n
      }
    })
    if (den <= 0 || heldDen <= 0 || den < floor || heldDen < floor) continue
    total += num / den - heldNum / heldDen
    weeks++
  }
  return weeks >= 2 ? total / weeks : null
}

export function choose(n: number, k: number): number {
  let out = 1
  for (let i = 1; i <= Math.min(k, n - k); i++) out = (out * (n - i + 1)) / i
  return Math.round(out)
}

function combinations(n: number, k: number): boolean[][] {
  const out: boolean[][] = []
  const pick = Array<boolean>(n).fill(false)
  const walk = (start: number, left: number) => {
    if (left === 0) {
      out.push([...pick])
      return
    }
    for (let index = start; index <= n - left; index++) {
      pick[index] = true
      walk(index + 1, left - 1)
      pick[index] = false
    }
  }
  walk(0, k)
  return out
}

/** A fixed draw of different splits, the real one first, so the same data always gives the same answer. */
function drawn(n: number, k: number, actual: boolean[]): boolean[][] {
  const key = (pick: boolean[]) => pick.map(Number).join("")
  const seen = new Set([key(actual)])
  const out = [actual]
  let state = 20261218
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  while (out.length < MAX_SPLITS) {
    const order = Array.from({ length: n }, (_, index) => index)
    for (let index = 0; index < k; index++) {
      const swap = index + Math.floor(random() * (n - index))
      ;[order[index], order[swap]] = [order[swap], order[index]]
    }
    const pick = Array<boolean>(n).fill(false)
    for (const index of order.slice(0, k)) pick[index] = true
    const id = key(pick)
    if (seen.has(id)) continue
    seen.add(id)
    out.push(pick)
  }
  return out
}

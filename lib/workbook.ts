import ExcelJS from "exceljs"
import { analyze, calculation } from "./analysis"
import { modelHeading } from "./chain"
import { T_TABLE } from "./estimate"
import { MAX_RESEMBLANCE, MAX_SPLIT_SHARE, MIN_SPLITS, SEGMENT_RULE_LINES } from "./method"
import type { Study } from "./types"

const LAST = 8000

export async function workbookBuffer(study: Study): Promise<Uint8Array> {
  const calc = calculation(study)
  const report = analyze(study)
  const book = new ExcelJS.Workbook()
  book.creator = "HarrierStone"
  book.created = new Date()

  const readme = book.addWorksheet("How to repeat")
  readme.columns = [{ width: 28 }, { width: 110 }]
  const lines: [string, string][] = [
    ["What this file is", "The rows behind the outcome, and the arithmetic the product used. Change a number on Rows and the formulas on Weeks and Estimate follow."],
    ["Method", modelHeading()],
    ["Reading", report.title],
    ["In one sentence", report.lede],
    ["Privacy floor", `A team under ${calc.floor} people is left out. An outcome row with n under ${calc.floor} is left out. A week whose included n sums to under ${calc.floor} is left out.`],
    ["Inside a week", "The week mean is the sum of value × n, divided by the sum of n, for included rows in that group."],
    ["The weekly gap", "Gets it first minus Waits, in each week both groups have. If everyone got it at once, it is the level for Gets it first, and the change cannot be separated from other changes in the same weeks."],
    ["The change", "The average weekly gap after go-live, minus the average weekly gap before. Each week counts equally."],
    ["The range", "A 95% interval from how much the weekly gap moves within each block of weeks. When a week resembles the one before it, the weeks hold less information than they seem to, so the range is widened. The t value comes from the t table sheet, at the row at or below the degrees of freedom."],
    ["The reshuffle check", "The Reshuffle sheet lists other ways the same teams could have been split, and the change each one would have shown. To repeat one, change the Group column on Rows and read the change on Estimate."],
    ["What is not in the change", "Spend, adoption, and the short check-in do not enter the change. They are on their own sheets so a reviewer can see them."],
    ["Sheets", "Groups, Rows, Weeks, Estimate, Reshuffle, Checks, Usage, t table. Weeks column D and F are formulas over Rows, and J to L are formulas over those. Estimate column B is formulas over Weeks. Estimate column C is the number the product published."],
  ]
  lines.forEach((line, index) => {
    readme.getRow(index + 1).values = line
  })
  readme.getColumn(1).font = { bold: true }

  const groups = book.addWorksheet("Groups")
  groups.addRow(["Team", "Group", "People", "In the estimate", "Why"])
  for (const team of calc.teams) groups.addRow([team.name, team.arm, team.headcount, team.included ? "Yes" : "No", team.reason])
  header(groups)

  const rows = book.addWorksheet("Rows")
  rows.addRow(["Period", "Team", "Group", "Metric id", "Metric", "Value", "N", "Included"])
  for (const row of calc.rows) {
    rows.addRow([row.period, row.team, row.group, row.metricId, row.metric, row.value, row.n, row.included])
  }
  header(rows)
  rows.getColumn(6).numFmt = "0.0000"
  rows.getColumn(8).numFmt = "0"

  const weeks = book.addWorksheet("Weeks")
  weeks.addRow(["Period", "Phase", "Metric id", "Gets it first mean", "Gets it first n", "Waits mean", "Waits n", "Product gets it first", "Product waits", "Weekly gap", "Gap minus its average", "Times the week before"])
  const ordered = [...calc.weeks].sort((a, b) => a.metricId.localeCompare(b.metricId) || a.phase.localeCompare(b.phase) || a.period.localeCompare(b.period))
  ordered.forEach((week, index) => {
    const excelRow = index + 2
    const phase = week.phase === "pre" ? "before" : "after"
    weeks.getCell(`A${excelRow}`).value = week.period
    weeks.getCell(`B${excelRow}`).value = phase
    weeks.getCell(`C${excelRow}`).value = week.metricId
    weeks.getCell(`E${excelRow}`).value = {
      formula: `SUMPRODUCT((Rows!$A$2:$A$${LAST}=A${excelRow})*(Rows!$D$2:$D$${LAST}=C${excelRow})*(Rows!$C$2:$C$${LAST}="Gets it first")*(Rows!$H$2:$H$${LAST}=1)*(Rows!$G$2:$G$${LAST}))`,
    }
    weeks.getCell(`D${excelRow}`).value = {
      formula: `IF(E${excelRow}<Study!$B$7,"",IFERROR(SUMPRODUCT((Rows!$A$2:$A$${LAST}=A${excelRow})*(Rows!$D$2:$D$${LAST}=C${excelRow})*(Rows!$C$2:$C$${LAST}="Gets it first")*(Rows!$H$2:$H$${LAST}=1)*(Rows!$F$2:$F$${LAST})*(Rows!$G$2:$G$${LAST}))/E${excelRow},""))`,
    }
    weeks.getCell(`G${excelRow}`).value = {
      formula: `SUMPRODUCT((Rows!$A$2:$A$${LAST}=A${excelRow})*(Rows!$D$2:$D$${LAST}=C${excelRow})*(Rows!$C$2:$C$${LAST}="Waits")*(Rows!$H$2:$H$${LAST}=1)*(Rows!$G$2:$G$${LAST}))`,
    }
    weeks.getCell(`F${excelRow}`).value = {
      formula: `IF(G${excelRow}<Study!$B$7,"",IFERROR(SUMPRODUCT((Rows!$A$2:$A$${LAST}=A${excelRow})*(Rows!$D$2:$D$${LAST}=C${excelRow})*(Rows!$C$2:$C$${LAST}="Waits")*(Rows!$H$2:$H$${LAST}=1)*(Rows!$F$2:$F$${LAST})*(Rows!$G$2:$G$${LAST}))/G${excelRow},""))`,
    }
    weeks.getCell(`H${excelRow}`).value = week.treatment
    weeks.getCell(`I${excelRow}`).value = week.control
    const at = excelRow
    const block = rangeOf(ordered, week.metricId, week.phase) ?? { start: at, end: at }
    weeks.getCell(`J${at}`).value = {
      formula: calc.comparison ? `IF(AND(ISNUMBER(D${at}),ISNUMBER(F${at})),D${at}-F${at},"")` : `IF(ISNUMBER(D${at}),D${at},"")`,
    }
    weeks.getCell(`K${at}`).value = { formula: `IF(ISNUMBER(J${at}),J${at}-AVERAGE(J$${block.start}:J$${block.end}),"")` }
    // Only weeks seven days apart count as neighbours.
    weeks.getCell(`L${at}`).value =
      at === block.start ? 0 : { formula: `IF(AND(ISNUMBER(K${at}),ISNUMBER(K${at - 1})),IF(DATEVALUE(A${at})-DATEVALUE(A${at - 1})=7,K${at}*K${at - 1},0),0)` }
  })
  header(weeks)
  for (const column of ["D", "E", "F", "G", "H", "I", "J", "K", "L"]) weeks.getColumn(column).numFmt = "0.0000"

  const primary = calc.metrics.find((metric) => metric.primary) ?? calc.metrics[0]
  const estimate = book.addWorksheet("Estimate")
  estimate.columns = [{ width: 42 }, { width: 22 }, { width: 22 }, { width: 64 }]
  estimate.addRow(["Piece", "From the rows", "Product published", "How the formula is built"])
  header(estimate)
  if (primary) {
    const before = rangeOf(ordered, primary.metricId, "pre")
    const after = rangeOf(ordered, primary.metricId, "post")
    const over = (block: Block, column: string) => `Weeks!${column}${block.start}:${column}${block.end}`
    const call = (name: string, block: Block | null, column: string) => (block ? `${name}(${over(block, column)})` : "NA()")
    // A group's own average, over the weeks that have a gap.
    const level = (block: Block | null, column: string) => (block ? `IFERROR(AVERAGEIF(${over(block, "J")},">-1E+300",${over(block, column)}),"")` : "NA()")
    const both = (name: string, column: string) =>
      [before, after].flatMap((block) => (block ? [`${name}(${over(block, column)})`] : [])).join("+") || "0"
    const fit = primary.fit
    const sign = primary.direction === "higher_better" ? 1 : -1
    const bar = fit.preT == null ? null : Math.abs(fit.preT * calc.practicalEffectPct)
    const spec: { key: string; label: string; formula: (at: (key: string) => string) => string; published: number | string | null; how: string }[] = [
      { key: "metric", label: "Metric", formula: () => `"${primary.name.replaceAll('"', '""')}"`, published: primary.name, how: "The metric the reading uses." },
      { key: "preT", label: "Gets it first, before", formula: () => level(before, "D"), published: fit.preT, how: "Average of the week means, over weeks that have a gap." },
      { key: "postT", label: "Gets it first, after", formula: () => level(after, "D"), published: fit.postT, how: "" },
      { key: "preC", label: "Waits, before", formula: () => (calc.comparison ? level(before, "F") : '""'), published: fit.preC, how: "Blank when everyone got it at once." },
      { key: "postC", label: "Waits, after", formula: () => (calc.comparison ? level(after, "F") : '""'), published: fit.postC, how: "Blank when everyone got it at once." },
      { key: "preGap", label: "Average weekly gap, before", formula: () => call("AVERAGE", before, "J"), published: fit.preGap, how: "Each week counts once." },
      { key: "postGap", label: "Average weekly gap, after", formula: () => call("AVERAGE", after, "J"), published: fit.postGap, how: "" },
      { key: "did", label: "Change", formula: (at) => `${at("postGap")}-${at("preGap")}`, published: fit.did, how: "How far the weekly gap moved." },
      { key: "nPre", label: "Weeks before", formula: () => call("COUNT", before, "J"), published: fit.nPre, how: "Weeks that have a gap." },
      { key: "nPost", label: "Weeks after", formula: () => call("COUNT", after, "J"), published: fit.nPost, how: "" },
      { key: "varPre", label: "Variance of the gap, before", formula: () => call("VAR.S", before, "J"), published: fit.varPre, how: "Sample variance." },
      { key: "varPost", label: "Variance of the gap, after", formula: () => call("VAR.S", after, "J"), published: fit.varPost, how: "" },
      {
        key: "resemblance",
        label: "Week-to-week resemblance",
        formula: (at) => `IFERROR(MIN(${MAX_RESEMBLANCE},MAX(0,(${both("SUM", "L")})/(${both("SUMSQ", "K")})+2/(${at("nPre")}+${at("nPost")}))),0)`,
        published: fit.resemblance,
        how: `How alike neighbouring weeks are. 2 divided by the weeks is added because short series understate it. Kept between 0 and ${MAX_RESEMBLANCE}.`,
      },
      { key: "inflation", label: "Variance multiplier", formula: (at) => `(1+${at("resemblance")})/(1-${at("resemblance")})`, published: fit.inflation, how: "1 when weeks are unrelated." },
      { key: "se", label: "Standard error", formula: (at) => `SQRT((${at("varPre")}/${at("nPre")}+${at("varPost")}/${at("nPost")})*${at("inflation")})`, published: fit.se, how: "Spread of the weekly gaps, not of the people inside a team." },
      {
        key: "df",
        label: "Degrees of freedom",
        formula: (at) =>
          `MAX(1,IFERROR((${at("varPre")}/${at("nPre")}+${at("varPost")}/${at("nPost")})^2/((${at("varPre")}/${at("nPre")})^2/(${at("nPre")}-1)+(${at("varPost")}/${at("nPost")})^2/(${at("nPost")}-1)),${at("nPre")}+${at("nPost")}-2)/${at("inflation")})`,
        published: fit.df,
        how: "Welch's formula, divided by the variance multiplier.",
      },
      { key: "t", label: "t multiplier", formula: (at) => `LOOKUP(${at("df")},'t table'!$A$2:$A$${T_TABLE.length + 1},'t table'!$B$2:$B$${T_TABLE.length + 1})`, published: fit.tCrit, how: "From the t table sheet, at the row at or below the degrees of freedom." },
      { key: "low", label: "Range, low", formula: (at) => `${at("did")}-${at("t")}*${at("se")}`, published: fit.ciLow, how: "Change minus t times the standard error." },
      { key: "high", label: "Range, high", formula: (at) => `${at("did")}+${at("t")}*${at("se")}`, published: fit.ciHigh, how: "Change plus t times the standard error." },
      { key: "bar", label: "Bar", formula: (at) => `ABS(${at("preT")}*Study!$B$8)`, published: bar, how: "Gets it first before, times the smallest change worth paying for." },
      {
        key: "side",
        label: "Where the range sits",
        formula: (at) =>
          sign > 0
            ? `IF(${at("low")}>=${at("bar")},"Past the bar",IF(${at("high")}<${at("bar")},"Short of the bar","Includes the bar"))`
            : `IF(${at("high")}<=-${at("bar")},"Past the bar",IF(${at("low")}>-${at("bar")},"Short of the bar","Includes the bar"))`,
        published: sideOf(fit.ciLow, fit.ciHigh, bar, sign),
        how: "Past the bar is needed for Cleared the bar. The Checks sheet lists anything that withheld the reading.",
      },
    ]
    const rowOf = new Map(spec.map((item, index) => [item.key, index + 2]))
    const at = (key: string) => `B${rowOf.get(key)}`
    spec.forEach((item, index) => {
      const excelRow = index + 2
      estimate.getCell(`A${excelRow}`).value = item.label
      // Without two weeks on each side there is no estimate, so there is nothing to build after the levels.
      if (fit.did != null || index < 7) estimate.getCell(`B${excelRow}`).value = { formula: item.formula(at) }
      estimate.getCell(`C${excelRow}`).value = item.published
      estimate.getCell(`D${excelRow}`).value = item.how
    })
    estimate.getColumn(2).numFmt = "0.0000"
    estimate.getColumn(3).numFmt = "0.0000"
  }

  const shuffle = book.addWorksheet("Reshuffle")
  shuffle.columns = [{ width: 60 }, { width: 18 }, { width: 18 }, { width: 24 }]
  shuffle.addRow(["Teams that get it first", "Change", "The real split", "At least as large"])
  header(shuffle)
  for (const split of calc.reshuffle?.rows ?? []) {
    shuffle.addRow([split.first.join(", "), split.change, split.actual ? "Yes" : "", split.atLeastAsLarge ? 1 : 0])
  }
  shuffle.getColumn(2).numFmt = "0.0000"

  const table = book.addWorksheet("t table")
  table.columns = [{ width: 22 }, { width: 22 }, { width: 26 }]
  table.addRow(["Degrees of freedom", "For a 95% range", "For four times in five"])
  header(table)
  for (const row of T_TABLE) table.addRow([...row])

  const checks = book.addWorksheet("Checks")
  checks.columns = [{ width: 36 }, { width: 28 }, { width: 80 }]
  checks.addRow(["Check", "Result", "Note"])
  header(checks)
  checks.addRow(["Reading", report.title, report.reasons.join(" ")])
  checks.addRow(["Rules that fired", report.rules.join(", "), "A directional reading is withheld when any blocking rule is in this list."])
  for (const reason of report.reasons) checks.addRow(["Reason", reason, ""])
  for (const warning of report.warnings) checks.addRow(["Also read", warning, ""])
  if (calc.reshuffle) {
    const last = calc.reshuffle.rows.length + 1
    const row = checks.addRow(["Splits with a change at least as large", null, `${report.reshuffleNote ?? ""} Cleared the bar is withheld above ${MAX_SPLIT_SHARE * 100}% when there are ${MIN_SPLITS} or more ways to split the teams.`])
    row.getCell(2).value = { formula: `SUM(Reshuffle!D2:D${last})/COUNT(Reshuffle!D2:D${last})` }
    row.getCell(2).numFmt = "0.0%"
  }
  if (report.power) checks.addRow(["Smallest change these groups can detect", report.power.mde, report.power.note])
  for (const line of SEGMENT_RULE_LINES) checks.addRow(["Adoption segment", line, ""])
  checks.addRow(["Reading note", report.nextStep, ""])

  const usage = book.addWorksheet("Usage")
  usage.addRow(["Period", "Team", "Active users", "Sessions per user", "Breadth", "Seat cost", "Token cost"])
  const teamName = new Map(study.teams.map((team) => [team.id, team.name]))
  for (const point of study.usage) {
    usage.addRow([point.period, teamName.get(point.teamId) ?? point.teamId, point.activeUsers, point.sessionsPerUser, point.breadth, point.seatCost, point.tokenCost])
  }
  header(usage)
  usage.addRow([])
  usage.addRow(["Seat spend in the window", report.spend.seats])
  usage.addRow(["Token spend", report.spend.tokens])
  usage.addRow(["Agent spend", report.spend.agents])
  usage.addRow(["Other spend", report.spend.other])
  usage.addRow(["Total", report.spend.total])

  const studySheet = book.addWorksheet("Study", { views: [{ state: "frozen", ySplit: 1 }] })
  studySheet.columns = [{ width: 32 }, { width: 48 }]
  studySheet.addRow(["Field", "Value"])
  header(studySheet)
  const fields: [string, string | number][] = [
    ["Company", study.company],
    ["Rollout", study.name],
    ["Tool", study.tool],
    ["Owner", study.owner],
    ["Rollout date", calc.rolloutDate],
    ["Privacy floor", calc.floor],
    ["Bar: smallest change worth paying for (%)", calc.practicalEffectPct],
    ["Waits", calc.comparison ? "Yes" : "No"],
    ["Metrics agreed", study.metricsLocked ? study.registeredAt ?? "Yes" : "No"],
    ["Groups confirmed", study.design.locked ? study.design.lockedAt ?? "Yes" : "No"],
    ["Sample data", study.demo ? "Yes" : study.origin.outcomes === "synthetic" ? "Some outcome rows" : "No"],
  ]
  fields.forEach((field, index) => {
    studySheet.getRow(index + 2).values = field
  })

  const buffer = await book.xlsx.writeBuffer()
  return new Uint8Array(buffer)
}

interface Block {
  start: number
  end: number
}

/** The rows on Weeks for one metric and phase. They are always next to each other. */
function rangeOf(weeks: { metricId: string; phase: "pre" | "post" }[], metricId: string, phase: "pre" | "post"): Block | null {
  const rows = weeks.flatMap((week, index) => (week.metricId === metricId && week.phase === phase ? [index + 2] : []))
  return rows.length === 0 ? null : { start: rows[0], end: rows[rows.length - 1] }
}

function sideOf(low: number | null, high: number | null, bar: number | null, sign: number): string | null {
  if (low == null || high == null || bar == null) return null
  if (sign > 0) return low >= bar ? "Past the bar" : high < bar ? "Short of the bar" : "Includes the bar"
  return high <= -bar ? "Past the bar" : low > -bar ? "Short of the bar" : "Includes the bar"
}

function header(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1)
  row.font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } }
}

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import ExcelJS from "exceljs"
import { applyFacts, stripFactRows, type StoredFact } from "./facts"
import { SOURCE_ORDER, checkTable, guessMapping, replacementNotes, templateCsv, templateHeaders, weekOf, type CheckContext, type RawTable } from "./ingest"
import { readTable, templateWorkbook } from "./read-table"
import { blankStudy } from "./study"
import type { Study } from "./types"

const ctx: CheckContext = {
  teams: ["Platform", "Payments", "Support East"],
  metrics: [
    { id: "eng.cycle_time", name: "Cycle time" },
    { id: "sup.csat", name: "CSAT" },
  ],
  rosterFunctions: { platform: "engineering", payments: "engineering", "support east": "support" },
  today: "2026-12-16",
}

function csv(text: string): Promise<RawTable> {
  return readTable("file.csv", new TextEncoder().encode(text)).then((result) => {
    if (!result.ok) throw new Error(result.error)
    return result.table
  })
}

async function xlsx(rows: (string | number | Date)[][]): Promise<RawTable> {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet("Data")
  for (const row of rows) sheet.addRow(row)
  const bytes = new Uint8Array((await book.xlsx.writeBuffer()) as ArrayBuffer)
  const result = await readTable("file.xlsx", bytes)
  if (!result.ok) throw new Error(result.error)
  return result.table
}

function run(source: Parameters<typeof checkTable>[0], table: RawTable, context = ctx) {
  return checkTable(source, table, guessMapping(source, table.headers), context)
}

describe("templates", () => {
  for (const source of SOURCE_ORDER) {
    it(`${source}: the CSV and Excel templates read back with every column mapped`, async () => {
      const fromCsv = await csv(templateCsv(source))
      assert.deepEqual(fromCsv.headers, templateHeaders(source))
      const book = await readTable("t.xlsx", await templateWorkbook(source))
      assert.ok(book.ok)
      assert.deepEqual(book.table.headers, templateHeaders(source))
      const mapping = guessMapping(source, fromCsv.headers)
      for (const header of templateHeaders(source)) assert.ok(Object.values(mapping).includes(header), `${header} maps itself`)
    })
  }
})

describe("each source loads end to end", () => {
  it("usage, from CSV", async () => {
    const result = run("usage", await csv("week,team,tool,active_users,sessions_per_user,breadth\n2026-11-04,platform,Cursor,30,4.5,45%\n2026-11-09,Payments,Cursor,12,2,0.3\n"))
    assert.deepEqual(result.errors, [])
    assert.equal(result.facts.length, 6)
    const active = result.facts.find((fact) => fact.metric === "usage.active_users" && fact.team === "Platform")
    assert.deepEqual(active, { week: "2026-11-02", team: "Platform", tool: "Cursor", metric: "usage.active_users", value: 30, n: 30 })
    assert.equal(result.facts.find((fact) => fact.metric === "usage.breadth" && fact.team === "Platform")?.value, 0.45)
    assert.ok(result.warnings.some((note) => note.includes("Monday")))
  })

  it("outcomes, from Excel with real date cells", async () => {
    const table = await xlsx([
      ["Week", "Team", "Metric", "Value", "N"],
      [new Date(Date.UTC(2026, 10, 2)), "Platform", "Cycle time", 31.5, 12],
      [new Date(Date.UTC(2026, 10, 2)), "Support East", "sup.csat", 4.4, 20],
    ])
    const result = run("outcomes", table)
    assert.deepEqual(result.errors, [])
    assert.deepEqual(
      result.facts.map((fact) => [fact.week, fact.team, fact.metric, fact.value, fact.n]),
      [
        ["2026-11-02", "Platform", "eng.cycle_time", 31.5, 12],
        ["2026-11-02", "Support East", "sup.csat", 4.4, 20],
      ],
    )
  })

  it("spend, by month, adding invoice lines that share a week, tool and category", async () => {
    const result = run("spend", await csv("month,tool,category,amount\n2026-11,Cursor,Seats,\"$1,200.00\"\n2026-11,Cursor,seat licenses,300\n2026-11,Cursor,API tokens,85.5\n2026-11,Cursor,Onboarding fee,500\n"))
    assert.deepEqual(result.errors, [])
    const byMetric = Object.fromEntries(result.facts.map((fact) => [fact.metric, fact]))
    assert.equal(byMetric["spend.seats"].value, 1500)
    assert.equal(byMetric["spend.seats"].week, "2026-11-02", "a month is stored on its first Monday")
    assert.equal(byMetric["spend.seats"].team, "")
    assert.equal(byMetric["spend.tokens"].value, 85.5)
    assert.equal(byMetric["spend.other"].value, 500)
    assert.ok(result.warnings.some((note) => note.includes("added to another row")))
  })

  it("roster, splitting a team's headcount across titles", async () => {
    const result = run("roster", await csv("team,function,title,headcount\nPlatform,Engineering,Software engineer,20\nPlatform,,Engineering manager,3\nData,engineering,Data scientist,6\nPayments,,,9\n"))
    assert.deepEqual(result.errors, [])
    assert.deepEqual(result.roster, [
      { name: "Platform", functionId: "engineering", headcount: 23, roleTitle: "Software engineer" },
      { name: "Data", functionId: "engineering", headcount: 6, roleTitle: "Data scientist" },
      { name: "Payments", functionId: "engineering", headcount: 9, roleTitle: null },
    ])
    assert.equal(result.facts.length, 0)
    assert.ok(result.warnings.some((note) => note.includes("Support East")), "names the team that will leave the roster")
  })

  it("check-in import, with question averages", async () => {
    const result = run("checkins", await csv("week,team,invited,replies,q1,q2\n2026-11-02,Platform,20,14,4.2,3.8\n"))
    assert.deepEqual(result.errors, [])
    assert.deepEqual(result.facts.map((fact) => [fact.metric, fact.value]).sort(), [
      ["checkin.invited", 20],
      ["checkin.q1", 4.2],
      ["checkin.q2", 3.8],
      ["checkin.replies", 14],
    ])
  })
})

describe("plain errors with row numbers", () => {
  it("dates, unknown teams, units and numbers", async () => {
    const result = run(
      "usage",
      await csv(
        [
          "week,team,tool,active_users,breadth",
          "2026-11-02,Platform,Cursor,30,0.5",
          "Nov 2,Platform,Cursor,30,0.5",
          "2026-11-02,Platfrom,Cursor,30,0.5",
          "2026-11-09,Platform,Cursor,-3,0.5",
          "2026-11-09,Payments,Cursor,thirty,45",
          "2027-03-01,Payments,Cursor,4,0.2",
          "2026-11-16,Payments,Cursor,4.5,0.2",
          "2026-02-30,Payments,Cursor,4,0.2",
        ].join("\n"),
      ),
    )
    const messages = result.errors.map((item) => `${item.row}: ${item.message}`)
    assert.deepEqual(result.facts, [], "nothing is saved while any row has an error")
    assert.ok(messages.some((text) => text.startsWith("3: ") && text.includes("isn't a date")))
    assert.ok(messages.some((text) => text.startsWith("4: ") && text.includes('"Platfrom" isn\'t a team in your roster')))
    assert.ok(messages.some((text) => text.startsWith("5: ") && text.includes("can't be negative")))
    assert.ok(messages.some((text) => text.startsWith("6: ") && text.includes("isn't a number")))
    assert.ok(messages.some((text) => text.startsWith("6: ") && text.includes("0.45, or as 45%")))
    assert.ok(messages.some((text) => text.startsWith("7: ") && text.includes("in the future")))
    assert.ok(messages.some((text) => text.startsWith("8: ") && text.includes("whole number")))
    assert.ok(messages.some((text) => text.startsWith("9: ") && text.includes("isn't a date")))
  })

  it("duplicates name the row they repeat", async () => {
    const result = run("outcomes", await csv("week,team,metric,value\n2026-11-02,Platform,Cycle time,30\n2026-11-04,platform,eng.cycle_time,31\n"))
    assert.deepEqual(result.errors, [{ row: 3, message: "Same week, team and metric as row 2. Keep one of them." }])
  })

  it("unknown metrics, replies above invited, and roster teams with no function", async () => {
    assert.match(run("outcomes", await csv("week,team,metric,value\n2026-11-02,Platform,Speed,1\n")).errors[0].message, /isn't a metric in any of your studies/)
    assert.match(run("checkins", await csv("week,team,invited,replies\n2026-11-02,Platform,5,9\n")).errors[0].message, /more than people invited/)
    const roster = run("roster", await csv("team,headcount\nBrand new,4\n"))
    assert.deepEqual(roster.errors, [{ row: 2, message: roster.errors[0].message }])
    assert.match(roster.errors[0].message, /new to your roster, so it needs a function/)
  })

  it("missing columns and an empty roster", async () => {
    const result = checkTable("outcomes", await csv("when,who\n2026-11-02,Platform\n"), {}, ctx)
    assert.equal(result.errors[0].row, 1)
    assert.match(result.errors[0].message, /Choose a column for Week, Team, Metric, Value/)
    const noRoster = run("usage", await csv("week,team,active_users\n2026-11-02,Platform,3\n"), { ...ctx, teams: [] })
    assert.match(noRoster.errors[0].message, /Upload your roster first/)
  })

  it("lists the first 50 errors and counts the rest", async () => {
    const rows = Array.from({ length: 80 }, () => "bad,Platform,Cursor,1")
    const result = run("usage", await csv(`week,team,tool,active_users\n${rows.join("\n")}`))
    assert.equal(result.errors.length, 50)
    assert.equal(result.moreErrors, 30)
  })

  it("refuses files it can't read", async () => {
    assert.match((await readTable("old.xls", new Uint8Array([1]))).ok ? "" : "xls", /xls/)
    const dup = await readTable("d.csv", new TextEncoder().encode("week,week\n1,2\n"))
    assert.equal(dup.ok, false)
    const broken = await readTable("b.xlsx", new TextEncoder().encode("not a workbook"))
    assert.deepEqual(broken, { ok: false, error: "This Excel file couldn't be opened. Save it again as .xlsx or .csv and upload it." })
  })
})

describe("people and privacy", () => {
  it("rolls one row per person up to team totals and keeps no names", async () => {
    const table = await csv("week,email,team,messages\n2026-11-02,a@x.com,Platform,10\n2026-11-02,b@x.com,Platform,20\n2026-11-02,c@x.com,Payments,6\n")
    const guessed = guessMapping("usage", table.headers)
    assert.equal(guessed.person, "email", "an email column with no active users column is taken as one row per person")
    const mapping = { ...guessed, sessions_per_user: "messages" }
    const result = checkTable("usage", table, mapping, ctx)
    assert.deepEqual(result.errors, [])
    assert.equal(result.personLevel, true)
    const platform = result.facts.filter((fact) => fact.team === "Platform")
    assert.equal(platform.find((fact) => fact.metric === "usage.active_users")?.value, 2)
    assert.equal(platform.find((fact) => fact.metric === "usage.sessions_per_user")?.value, 15)
    assert.ok(!JSON.stringify(result).includes("a@x.com"))
  })

  it("leaves out name columns that aren't mapped", async () => {
    const result = run("outcomes", await csv("week,team,metric,value,email\n2026-11-02,Platform,Cycle time,30,a@x.com\n"))
    assert.ok(result.warnings.some((note) => note.includes("Left out email")))
    assert.ok(!JSON.stringify(result.facts).includes("a@x.com"))
  })
})

describe("column mapping", () => {
  it("guesses from header names, then prefers the saved mapping", async () => {
    const headers = ["Week Start", "Department", "WAU", "Product"]
    const guessed = guessMapping("usage", headers)
    assert.equal(guessed.week, "Week Start")
    assert.equal(guessed.team, "Department")
    assert.equal(guessed.active_users, "WAU")
    assert.equal(guessed.tool, "Product")
    const remembered = guessMapping("usage", headers, { week: "Week Start", team: "Department", tool: null, active_users: "WAU" })
    assert.equal(remembered.tool, null, "a column the person set to not used stays not used")
  })

  it("reads weeks in every accepted form", () => {
    assert.equal(weekOf("2026-11-05", false), "2026-11-02")
    assert.equal(weekOf("11/5/2026", false), "2026-11-02")
    assert.equal(weekOf("2026-11-05T13:00:00Z", false), "2026-11-02")
    assert.equal(weekOf("2026-11", false), null)
    assert.equal(weekOf("2026-12", true), "2026-12-07")
  })

  it("says which earlier upload a file replaces", () => {
    const notes = replacementNotes(
      [{ week: "2026-11-02", team: "Platform", metric: "usage.active_users", tool: "Cursor", value: 3, n: 3 }],
      [
        { week: "2026-11-02", team: "Platform", metric: "usage.active_users", tool: "Cursor", uploadId: "u1", fileName: "nov.csv", createdAt: "2026-11-10T09:00:00Z" },
        { week: "2026-11-09", team: "Platform", metric: "usage.active_users", tool: "Cursor", uploadId: "u1", fileName: "nov.csv", createdAt: "2026-11-10T09:00:00Z" },
      ],
    )
    assert.deepEqual(notes, ["Replaces 1 value from nov.csv, uploaded Nov 10, 2026. Rolling this file back brings them back."])
  })
})

describe("studies read weekly facts", () => {
  function teamStudy(): Study {
    const study = blankStudy({ company: "Test", name: "Cursor study", functionId: "engineering", investmentKind: "seats", tool: "Cursor", population: "Everyone", owner: "Owner" })
    study.privacyFloor = 5
    study.teams = [
      { id: "t1", name: "Platform", roleId: "", headcount: 20, arm: "treatment" },
      { id: "t2", name: "Payments", roleId: "", headcount: 10, arm: "control" },
      { id: "t3", name: "Tiny", roleId: "", headcount: 3, arm: "control" },
    ]
    study.metrics = [{ id: "eng.cycle_time", name: "Cycle time", description: "", unit: "hours", direction: "lower_better", sourceHint: "", custom: false, perPerson: false, costDenominator: false, costUnit: "" }]
    study.outcomes = [{ period: "2026-10-26", teamId: "t1", metricId: "eng.cycle_time", value: 40, n: 20 }, { period: "2026-11-02", teamId: "t1", metricId: "eng.cycle_time", value: 99, n: 20 }]
    study.usage = []
    study.checkIns = []
    return study
  }
  const f = (fact: Partial<StoredFact>): StoredFact => ({ week: "2026-11-02", team: "Platform", metric: "", tool: "", value: 0, n: null, source: "outcomes", uploadId: "u1", ...fact })

  it("adds its teams' outcomes, usage, spend and check-ins, with uploaded values winning", () => {
    const study = applyFacts(teamStudy(), [
      f({ metric: "Cycle time", value: 30, n: 20 }),
      f({ team: "Tiny", metric: "eng.cycle_time", value: 1 }),
      f({ team: "Unknown", metric: "eng.cycle_time", value: 1 }),
      f({ source: "usage", metric: "usage.active_users", tool: "Cursor", value: 15 }),
      f({ source: "usage", metric: "usage.active_users", tool: "Copilot", value: 99, team: "Payments" }),
      f({ source: "spend", metric: "spend.seats", tool: "cursor", team: "", value: 1200 }),
      f({ source: "checkins", metric: "checkin.invited", value: 20 }),
      f({ source: "checkins", metric: "checkin.replies", value: 12 }),
    ])
    const outcome = study.outcomes.filter((point) => point.period === "2026-11-02")
    assert.deepEqual(outcome.map((point) => [point.teamId, point.value, point.upload]), [["t1", 30, "u1"]], "the fact replaces the stored 99; small and unknown teams are left out")
    assert.equal(study.outcomes.length, 2)
    assert.deepEqual(study.usage.map((point) => [point.teamId, point.activeUsers, point.seatCost]), [["t1", 15, 1200]], "another tool's usage is left out; company-wide spend goes to the first team that gets it first")
    assert.deepEqual(study.checkIns.map((item) => [item.period, item.invited, item.replies]), [["2026-11-02", 20, 12]])
  })

  it("never saves rows that came from facts", () => {
    const study = applyFacts(teamStudy(), [f({ metric: "Cycle time", value: 30, n: 20 })])
    const stored = stripFactRows(study)
    assert.deepEqual(stored.outcomes.map((point) => point.value).sort(), [40, 99], "the stored row the fact covered is put back, so a roll back brings it back")
    assert.equal("shadowedByFacts" in stored, false)
    const original = teamStudy()
    assert.equal(stripFactRows(original), original)
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { matchDetail } from "./ontology"
import { roleBalance, teamSlots } from "./org"
import { buildAppDemos } from "./synthetic"
import type { Team } from "./types"

describe("how a title matched", () => {
  it("names an exact title, an alternate title, and a keyword rule separately", () => {
    const exact = matchDetail("Software Developers")
    const alternate = matchDetail("Software Engineer")
    const rule = matchDetail("Data Engineer")
    assert.equal(exact?.how, "exact")
    assert.equal(alternate?.how, "alternate")
    assert.equal(alternate?.matchedTitle, "Software Engineer")
    assert.equal(alternate?.occupationTitle, "Software Developers")
    assert.equal(rule?.how, "rule")
    assert.notEqual(rule?.how, "alternate")
  })
})

describe("titles on a group", () => {
  it("keeps an older single role as one title with the group headcount", () => {
    const team = { id: "t", name: "Platform", roleId: "r1", headcount: 12, arm: "treatment" } as Team
    assert.deepEqual(teamSlots(team), [{ roleId: "r1", headcount: 12 }])
  })

  it("puts engineering managers, QA, and developer advocates inside groups", () => {
    const cursor = buildAppDemos().find((study) => study.id === "meridian")
    assert.ok(cursor)
    const titles = new Map<string, number>()
    for (const team of cursor.teams) {
      for (const slot of teamSlots(team)) {
        const role = cursor.roles.find((item) => item.id === slot.roleId)
        titles.set(role?.title ?? slot.roleId, (titles.get(role?.title ?? "") ?? 0) + slot.headcount)
      }
    }
    assert.equal(titles.get("Engineering Manager"), 12)
    assert.equal(titles.get("QA Engineer"), 10)
    assert.equal(titles.get("Developer Advocate"), 4)
    assert.equal(
      cursor.roles.some((role) => !cursor.teams.some((team) => teamSlots(team).some((slot) => slot.roleId === role.id))),
      false,
    )
  })

  it("says when the two sides do not share most occupations", () => {
    const study = buildAppDemos().find((item) => item.id === "halcyon")
    assert.ok(study)
    const balance = roleBalance(study)
    assert.equal(balance?.similar, false)
    assert.ok((balance?.occupations.length ?? 0) > 1)
  })
})

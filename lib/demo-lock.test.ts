import assert from "node:assert/strict"
import fs from "fs"
import { afterEach, describe, it } from "node:test"
import bcrypt from "bcryptjs"
import { productGate, readInvite, signInvite, signSession } from "./access-token"
import { checkFounder } from "./founder"
import { loadGuest, saveGuest } from "./guest-store"

const previous = {
  NODE_ENV: process.env.NODE_ENV,
  SESSION_SECRET: process.env.SESSION_SECRET,
  OWNER_EMAILS: process.env.OWNER_EMAILS,
  OWNER_PASSWORD_HASH: process.env.OWNER_PASSWORD_HASH,
}

function setEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

afterEach(() => {
  setEnv("NODE_ENV", previous.NODE_ENV)
  setEnv("SESSION_SECRET", previous.SESSION_SECRET)
  setEnv("OWNER_EMAILS", previous.OWNER_EMAILS)
  setEnv("OWNER_PASSWORD_HASH", previous.OWNER_PASSWORD_HASH)
})

describe("private access", () => {
  it("sends a visitor with no session to contact", () => {
    process.env.SESSION_SECRET = "test-secret"
    assert.equal(productGate("/studies/meridian/canvas", undefined, "production"), "/contact")
    assert.equal(productGate("/rollouts", undefined, "production"), "/contact")
    assert.equal(productGate("/renewals", undefined, "production"), "/contact")
    assert.equal(productGate("/calendar/abc", undefined, "production"), null)
    assert.equal(productGate("/samples/roles", undefined, "production"), "/contact")
    assert.equal(productGate("/", undefined, "production"), null)
    assert.equal(productGate("/contact", undefined, "production"), null)
    assert.equal(productGate("/studies/meridian/canvas", undefined, "development"), null)
  })

  it("accepts a founder login and the session it creates", async () => {
    process.env.SESSION_SECRET = "test-secret"
    process.env.OWNER_EMAILS = "labjckt@gmail.com, second@example.com"
    process.env.OWNER_PASSWORD_HASH = bcrypt.hashSync("local-pass", 4)
    assert.equal(await checkFounder("labjckt@gmail.com", "local-pass"), true)
    assert.equal(await checkFounder("second@example.com", "local-pass"), true)
    assert.equal(await checkFounder("labjckt@gmail.com", "wrong"), false)
    assert.equal(await checkFounder("other@example.com", "local-pass"), false)
    const exp = Math.floor(Date.now() / 1000) + 3600
    const token = signSession({ role: "founder", sid: "founder-1", exp, email: "labjckt@gmail.com" })
    assert.equal(productGate("/rollouts", token, "production"), null)
  })

  it("accepts a valid invite", () => {
    process.env.SESSION_SECRET = "test-secret"
    const token = signInvite("Northwind", 7)
    const result = readInvite(token)
    assert.equal(result.ok, true)
    if (result.ok) assert.equal(result.invite.name, "Northwind")
  })

  it("rejects an expired invite", () => {
    process.env.SESSION_SECRET = "test-secret"
    const token = signInvite("Northwind", 7, Date.now() - 8 * 86400 * 1000)
    const result = readInvite(token)
    assert.deepEqual(result, { ok: false, reason: "expired" })
  })

  it("rejects an altered invite", () => {
    process.env.SESSION_SECRET = "test-secret"
    const token = signInvite("Northwind", 7)
    const flipped = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`
    const result = readInvite(flipped)
    assert.deepEqual(result, { ok: false, reason: "altered" })
  })

  it("keeps a guest edit off the shared demo", () => {
    const file = "data/db.json"
    const before = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0
    const guest = loadGuest("guest-edits")
    const study = guest.studies[0]
    assert.ok(study)
    const original = study.name
    study.name = "Only the guest"
    saveGuest("guest-edits", guest)
    assert.equal(loadGuest("guest-edits").studies[0]?.name, "Only the guest")
    assert.equal(loadGuest("founder-view").studies.find((item) => item.id === study.id)?.name, original)
    const after = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0
    assert.equal(after, before)
  })
})

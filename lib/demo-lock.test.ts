import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import { productGate, readInvite, signInvite, signSession } from "./access-token"
import { safeNextPath } from "./safe-next"

const previous = {
  NODE_ENV: process.env.NODE_ENV,
  SESSION_SECRET: process.env.SESSION_SECRET,
}

function setEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

afterEach(() => {
  setEnv("NODE_ENV", previous.NODE_ENV)
  setEnv("SESSION_SECRET", previous.SESSION_SECRET)
})

describe("private access", () => {
  it("sends a visitor with no session to sign in", () => {
    process.env.SESSION_SECRET = "test-secret"
    assert.equal(productGate("/studies/meridian/canvas", undefined, "production"), "/signin")
    assert.equal(productGate("/rollouts", undefined, "production"), "/signin")
    assert.equal(productGate("/renewals", undefined, "production"), "/signin")
    assert.equal(productGate("/admin", undefined, "production"), "/signin")
    assert.equal(productGate("/calendar/abc", undefined, "production"), null)
    assert.equal(productGate("/samples/roles", undefined, "production"), "/signin")
    assert.equal(productGate("/", undefined, "production"), null)
    assert.equal(productGate("/contact", undefined, "production"), null)
    assert.equal(productGate("/studies/meridian/canvas", undefined, "development"), null)
  })

  it("lets a signed-in member and a guest visit through", () => {
    process.env.SESSION_SECRET = "test-secret"
    assert.equal(productGate("/rollouts", undefined, "production", true), null)
    const exp = Math.floor(Date.now() / 1000) + 3600
    const guest = signSession({ role: "guest", sid: "guest-1", exp, name: "Northwind" })
    assert.equal(productGate("/rollouts", guest, "production"), null)
    const expired = signSession({ role: "guest", sid: "guest-2", exp: Math.floor(Date.now() / 1000) - 10, name: "Old" })
    assert.equal(productGate("/rollouts", expired, "production"), "/signin")
  })

  it("returns only to paths on this site after sign-in", () => {
    assert.equal(safeNextPath("/studies/abc?mode=run"), "/studies/abc?mode=run")
    assert.equal(safeNextPath("https://evil.test/"), "/rollouts")
    assert.equal(safeNextPath("//evil.test/"), "/rollouts")
    assert.equal(safeNextPath("/\\evil.test"), "/rollouts")
    assert.equal(safeNextPath(undefined), "/rollouts")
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
})

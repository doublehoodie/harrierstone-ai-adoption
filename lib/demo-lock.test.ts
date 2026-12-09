import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import { demoPathLocked } from "./demo-lock"

const previous = process.env.NODE_ENV

function setNodeEnv(value: string | undefined) {
  Reflect.set(process.env, "NODE_ENV", value)
}

afterEach(() => {
  setNodeEnv(previous)
})

describe("demo lock", () => {
  it("leaves every route open on the local dev server", () => {
    setNodeEnv("development")
    assert.equal(demoPathLocked("/studies/meridian/canvas"), false)
    assert.equal(demoPathLocked("/rollouts"), false)
  })

  it("closes the product outside local dev and leaves the marketing pages", () => {
    setNodeEnv("production")
    for (const path of ["/studies", "/studies/meridian/canvas", "/rollouts", "/baseline", "/settings", "/notice", "/notice/meridian", "/samples/roles"]) {
      assert.equal(demoPathLocked(path), true, path)
    }
    for (const path of ["/", "/research", "/contact", "/studies-extra"]) {
      assert.equal(demoPathLocked(path), false, path)
    }
  })
})

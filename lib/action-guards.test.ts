import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { CAPABILITIES, can, capabilitiesOf, deniedMessage } from "./permissions"

/*
 * Every server action must decide who may call it before it does anything:
 *   guard(capability)  for company changes (lib/store.ts),
 *   edit(...)          for study changes, which calls guard itself (app/actions.ts),
 *   requireAdmin()     for HarrierStone staff (app/admin/actions.ts),
 *   currentViewer() / currentAccess()  for actions that only need someone signed in.
 * The few public ones are listed here by name, with the reason.
 */
const PUBLIC: Record<string, string> = {
  redeemInvite: "opens a guest visit from a signed demo link",
  sendSignInLink: "asks Supabase to email a sign-in link; reveals nothing about accounts",
  signInWithProvider: "starts Google or Microsoft sign-in",
  signOut: "ends the caller's own session",
}

const CHECKS = ["guard(", "edit(", "requireAdmin()", "currentViewer()", "currentAccess()"]

function serverActionFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...serverActionFiles(path))
    else if (/\.tsx?$/.test(name) && readFileSync(path, "utf8").startsWith('"use server"')) out.push(path)
  }
  return out
}

function exportedActions(source: string): { name: string; body: string }[] {
  const parts = source.split(/^export async function /m).slice(1)
  return parts.map((part) => {
    const name = part.slice(0, part.search(/[(<]/))
    const end = part.search(/^}\s*$/m)
    return { name, body: part.slice(0, end === -1 ? undefined : end) }
  })
}

describe("server actions", () => {
  const files = serverActionFiles("app")

  it("finds the action files", () => {
    assert.ok(files.length >= 5, files.join(", "))
  })

  for (const file of files) {
    for (const action of exportedActions(readFileSync(file, "utf8"))) {
      it(`${file}: ${action.name} checks who is calling`, () => {
        if (PUBLIC[action.name]) return
        const head = action.body.split("\n").slice(0, 12).join("\n")
        assert.ok(
          CHECKS.some((check) => head.includes(check)),
          `${action.name} must start with guard(...), edit(...), requireAdmin() or a viewer check, or be listed as public with a reason`,
        )
      })
    }
  }
})

describe("roles", () => {
  it("owners can do everything", () => {
    for (const capability of CAPABILITIES) assert.equal(can("owner", capability), true, capability)
  })

  it("study leads run studies and tools and upload data, nothing else company-wide", () => {
    assert.deepEqual(capabilitiesOf("study_lead").sort(), ["data.upload", "study.decide", "study.delete", "study.edit", "tool.edit"])
  })

  it("finance approvers approve rates, manage tool costs and upload data only", () => {
    assert.deepEqual(capabilitiesOf("finance_approver").sort(), ["data.upload", "rate.approve", "tool.edit"])
  })

  it("viewers and anyone without a role change nothing", () => {
    for (const capability of CAPABILITIES) {
      assert.equal(can("viewer", capability), false, capability)
      assert.equal(can(null, capability), false, capability)
    }
  })

  it("explains a refusal by role", () => {
    assert.equal(deniedMessage("viewer"), "Viewers can't make this change. Ask an owner.")
    assert.equal(deniedMessage(null), "Sign in to your company to make changes.")
  })
})

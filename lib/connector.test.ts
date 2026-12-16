import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ConnectorError, createHttp, retryAfterMs } from "./connector/http"
import { authorizeUrl, freshTokens, needsRefresh, newPkce, sameState } from "./connector/oauth"
import { mapOpenAI, openaiAdapter, readCosts, readUsage } from "./connector/openai"
import { bindLiveSources, overlayConnections, storedConnections, usableSource } from "./connector/overlay"
import { MissingKeyError, connectorKey, keyHint, open, seal } from "./connector/secret-box"
import { defaultSettings, retryDelayHours, syncWindow } from "./connector/sync"
import { createHash } from "node:crypto"
import { blankStudy } from "./study"
import type { ChainNode } from "./types"

const KEY = Buffer.alloc(32, 7)

describe("connector keys", () => {
  it("seals and opens a key, and a wrong key or a changed value fails", () => {
    const sealed = seal("sk-admin-abcdef123456", KEY)
    assert.ok(sealed.startsWith("v1."))
    assert.ok(!sealed.includes("abcdef"), "the stored form gives nothing away")
    assert.equal(open(sealed, KEY), "sk-admin-abcdef123456")
    assert.notEqual(seal("same", KEY), seal("same", KEY), "each seal uses a fresh nonce")
    assert.throws(() => open(sealed, Buffer.alloc(32, 8)))
    const parts = sealed.split(".")
    parts[3] = Buffer.from("tampered").toString("base64url")
    assert.throws(() => open(parts.join("."), KEY))
  })

  it("needs a 64-character hex key from the environment", () => {
    assert.throws(() => connectorKey({}), MissingKeyError)
    assert.throws(() => connectorKey({ CONNECTOR_ENCRYPTION_KEY: "short" }), MissingKeyError)
    assert.equal(connectorKey({ CONNECTOR_ENCRYPTION_KEY: "ab".repeat(32) }).length, 32)
    assert.equal(keyHint("sk-admin-xyz9876"), "9876")
  })
})

function answer(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers })
}

function fakeFetch(answers: (Response | Error)[]) {
  const calls: string[] = []
  const fn = (async (url: string) => {
    calls.push(String(url))
    const next = answers.shift()
    if (!next) throw new Error("no more answers")
    if (next instanceof Error) throw next
    return next
  }) as unknown as typeof fetch
  return { fn, calls }
}

describe("connector requests", () => {
  const waits: number[] = []
  const http = (answers: (Response | Error)[], deadline?: number) =>
    createHttp({ vendor: "OpenAI", fetch: fakeFetch(answers).fn, sleep: async (ms) => void waits.push(ms), now: () => 0, deadline, backoff: [10, 20, 30] })

  it("waits as long as a rate limit asks, then carries on", async () => {
    waits.length = 0
    const result = await http([answer(429, {}, { "retry-after": "2" }), answer(200, { ok: 1 })]).getJson("https://x", {})
    assert.deepEqual(result, { ok: 1 })
    assert.deepEqual(waits, [2000])
  })

  it("gives up on a rate limit that asks for too long, for the next sync to retry", async () => {
    await assert.rejects(http([answer(429, {}, { "retry-after": "600" })]).getJson("https://x", {}), (error: ConnectorError) => error.kind === "rate_limit")
  })

  it("backs off on server and network errors, then stops", async () => {
    waits.length = 0
    assert.deepEqual(await http([answer(502), new Error("reset"), answer(200, [1])]).getJson("https://x", {}), [1])
    assert.deepEqual(waits, [10, 20])
    await assert.rejects(http([answer(500), answer(500), answer(500), answer(500)]).getJson("https://x", {}), (error: ConnectorError) => error.kind === "vendor")
  })

  it("names a revoked or weak key plainly and doesn't retry it", async () => {
    await assert.rejects(http([answer(401)]).getJson("https://x", {}), (error: ConnectorError) => error.kind === "auth" && /revoked/.test(error.message))
    await assert.rejects(http([answer(403)]).getJson("https://x", {}), (error: ConnectorError) => error.kind === "permission")
  })

  it("stops before the run's deadline instead of waiting past it", async () => {
    await assert.rejects(http([answer(429, {}, { "retry-after": "5" })], 1000).getJson("https://x", {}), (error: ConnectorError) => error.kind === "time")
  })

  it("reads Retry-After as seconds or a date", () => {
    assert.equal(retryAfterMs("3", 0), 3000)
    assert.equal(retryAfterMs(new Date(5000).toUTCString(), 0), 5000)
    assert.equal(retryAfterMs(null, 0), null)
  })
})

describe("sign-in helper", () => {
  const provider = { authorizeUrl: "https://vendor.test/authorize", tokenUrl: "https://vendor.test/token", clientId: "client", clientSecret: "secret", scopes: ["read", "usage"] }

  it("builds a PKCE sign-in address with state", () => {
    const { verifier, challenge } = newPkce()
    assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"))
    const url = new URL(authorizeUrl(provider, { redirectUri: "https://app.test/cb", state: "abc", challenge }))
    assert.equal(url.searchParams.get("code_challenge_method"), "S256")
    assert.equal(url.searchParams.get("scope"), "read usage")
    assert.equal(url.searchParams.get("state"), "abc")
    assert.equal(sameState("abc", "abc"), true)
    assert.equal(sameState("abc", "abd"), false)
    assert.equal(sameState("", ""), false)
  })

  it("refreshes a token shortly before it expires and keeps the refresh token", async () => {
    const tokens = { accessToken: "old", refreshToken: "r1", expiresAt: 1_000_000 }
    assert.equal(needsRefresh(tokens, 0), false)
    assert.equal(needsRefresh(tokens, 900_000), true)
    let posted = ""
    const fetchFn = (async (_url: string, init: RequestInit) => {
      posted = String(init.body)
      return answer(200, { access_token: "new", expires_in: 3600 })
    }) as unknown as typeof fetch
    const fresh = await freshTokens(provider, tokens, { fetch: fetchFn, now: 900_000 })
    assert.match(posted, /grant_type=refresh_token/)
    assert.deepEqual(fresh, { accessToken: "new", refreshToken: "r1", expiresAt: 900_000 + 3_600_000 })
    assert.equal(await freshTokens(provider, tokens, { fetch: fetchFn, now: 0 }), tokens)
  })
})

/*
 * OpenAI answers in the shape its organization costs and usage reports return. IDs and amounts are made up
 * and no names or emails appear; replace with a recorded answer once a real account is connected.
 */
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000
const COST_PAGE = {
  object: "page",
  has_more: false,
  next_page: null,
  data: [
    {
      object: "bucket",
      start_time: day("2026-11-30"),
      end_time: day("2026-12-01"),
      results: [
        { object: "organization.costs.result", amount: { value: 12.5, currency: "usd" }, line_item: null, project_id: "proj_platform" },
        { object: "organization.costs.result", amount: { value: 4, currency: "usd" }, line_item: null, project_id: "proj_lab" },
      ],
    },
    {
      object: "bucket",
      start_time: day("2026-12-02"),
      end_time: day("2026-12-03"),
      results: [{ object: "organization.costs.result", amount: { value: "7.25", currency: "usd" }, line_item: null, project_id: "proj_platform" }],
    },
  ],
}
const USAGE_PAGE = {
  object: "page",
  has_more: false,
  next_page: null,
  data: [
    {
      object: "bucket",
      start_time: day("2026-11-30"),
      results: [
        { object: "organization.usage.completions.result", num_model_requests: 3, project_id: "proj_platform", user_id: "user_1" },
        { object: "organization.usage.completions.result", num_model_requests: 1, project_id: "proj_platform", user_id: "user_2" },
        { object: "organization.usage.completions.result", num_model_requests: 5, project_id: "proj_lab", user_id: "user_3" },
      ],
    },
    {
      object: "bucket",
      start_time: day("2026-12-01"),
      results: [
        { object: "organization.usage.completions.result", num_model_requests: 2, project_id: "proj_platform", user_id: "user_1" },
        { object: "organization.usage.completions.result", num_model_requests: 0, project_id: "proj_platform", user_id: "user_4" },
      ],
    },
  ],
}

describe("OpenAI connector", () => {
  const window = { from: "2026-11-30", to: "2026-12-08" }
  const settings = { tool: "OpenAI API", teamByProject: { proj_platform: "Platform" } }

  it("adds up daily cost per week and team, with unmatched projects company-wide", () => {
    const output = mapOpenAI({ costs: readCosts(COST_PAGE.data), usage: readUsage(USAGE_PAGE.data) }, settings, window)
    const spend = output.facts.spend ?? []
    assert.deepEqual(
      spend.map((fact) => [fact.week, fact.team, fact.metric, fact.tool, fact.value]).sort(),
      [
        ["2026-11-30", "", "spend.tokens", "OpenAI API", 4],
        ["2026-11-30", "Platform", "spend.tokens", "OpenAI API", 19.75],
      ],
    )
    assert.match(output.notes[0], /1 project isn't matched to a team yet/)
  })

  it("counts each person once a week per team, and keeps no user IDs", () => {
    const output = mapOpenAI({ costs: [], usage: readUsage(USAGE_PAGE.data) }, settings, window)
    assert.deepEqual(output.facts.usage, [{ week: "2026-11-30", team: "Platform", metric: "usage.active_users", tool: "OpenAI API", value: 2, n: 2 }])
    assert.ok(!JSON.stringify(output).includes("user_"), "user IDs never leave the mapping")
  })

  it("leaves out days outside the window", () => {
    const output = mapOpenAI({ costs: readCosts(COST_PAGE.data), usage: [] }, settings, { from: "2026-12-07", to: "2026-12-14" })
    assert.deepEqual(output.facts.spend, [])
  })

  it("asks for costs and per-person usage by project, following every page", async () => {
    const asked: string[] = []
    const pages: Record<string, unknown[]> = {
      costs: [{ ...COST_PAGE, has_more: true, next_page: "page_2" }, COST_PAGE],
      "usage/completions": [USAGE_PAGE],
    }
    const http = {
      async getJson(url: string) {
        asked.push(url)
        const path = new URL(url).pathname.replace("/v1/organization/", "")
        return pages[path].shift()
      },
    }
    const raw = await openaiAdapter.fetch("sk-admin-test", window, http)
    assert.equal(raw.costs.length, 6)
    const costUrl = new URL(asked[0])
    assert.deepEqual(costUrl.searchParams.getAll("group_by"), ["project_id"])
    assert.equal(costUrl.searchParams.get("bucket_width"), "1d")
    assert.equal(new URL(asked[1]).searchParams.get("page"), "page_2")
    assert.deepEqual(new URL(asked[2]).searchParams.getAll("group_by"), ["project_id", "user_id"])
  })

  it("matches projects named like a roster team on its own", () => {
    const settings = defaultSettings(openaiAdapter as never, { projects: [{ id: "p1", name: "platform" }, { id: "p2", name: "Research lab" }] }, ["Platform", "Data"])
    assert.deepEqual(settings, { tool: "OpenAI API", teamByProject: { p1: "Platform" } })
  })
})

describe("sync schedule", () => {
  it("fetches 26 weeks the first time, and from a week before the last one after that", () => {
    assert.deepEqual(syncWindow("2026-12-16", null, false), { from: "2026-06-22", to: "2026-12-17", lastWeek: "2026-12-14" })
    assert.deepEqual(syncWindow("2026-12-16", "2026-12-07", false), { from: "2026-11-30", to: "2026-12-17", lastWeek: "2026-12-14" })
    assert.equal(syncWindow("2026-12-16", "2026-12-07", true).from, "2026-06-22", "changed settings fetch every week again")
    assert.equal(syncWindow("2026-12-16", "2025-01-06", false).from, "2026-06-22", "never more than 26 weeks")
  })

  it("waits longer after each failure in a row", () => {
    assert.deepEqual([1, 2, 3, 4].map(retryDelayHours), [1, 6, 24, 24])
  })
})

describe("real sources only, outside the Sample company", () => {
  const connected = (address: string) => ({ connected: true, connectedAt: "2026-12-01", address, waitingFor: null, waitingEmail: null, contract: null, warehouse: null })

  it("keeps files, contracts and live connectors, and drops what the old demo marked connected", () => {
    assert.equal(usableSource("csv-usage"), true)
    assert.equal(usableSource("chatgpt"), true, "a contract is entered by hand")
    assert.equal(usableSource("openai-api"), true)
    assert.equal(usableSource("cursor"), false)
    assert.equal(usableSource("snowflake"), false)
    const stored = { cursor: connected("Cursor"), chatgpt: connected("40 seats"), "openai-api": connected("demo") }
    assert.deepEqual(Object.keys(storedConnections(stored)), ["chatgpt"])
    const overlay = overlayConnections(stored, [], [])
    assert.deepEqual(Object.keys(overlay), ["chatgpt"], "a live connector counts only with a real connection")
  })

  it("binds blocks to live connections, shows who a link waits for, and clears sources that can't be used", () => {
    const study = blankStudy({ company: "Acme", name: "S", functionId: "engineering", investmentKind: "seats", tool: "OpenAI API", population: "Eng", owner: "VP" })
    const node = (id: string, adapterId: string, extra: object = {}) => ({ id, kind: "use", title: id, source: { adapterId, ...extra } }) as unknown as ChainNode
    study.graph = { nodes: [node("a", "openai-api", { connectionId: "openai-api" }), node("b", "cursor", { connectionId: "cursor" }), node("c", "csv-usage", { csv: true })], edges: [] } as never
    const waiting = overlayConnections({}, [], [{ id: "i", adapterId: "openai-api", recipientName: "Sam", recipientEmail: "sam@x.test", createdByEmail: null, createdAt: "", expiresAt: "" }])
    bindLiveSources(study, waiting)
    const [a, b, c] = study.graph.nodes
    assert.equal(a.source?.connectionId, undefined)
    assert.equal(a.source?.waitingFor, "Sam")
    assert.equal(b.source, undefined)
    assert.equal(c.source?.csv, true)
  })
})

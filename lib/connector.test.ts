import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ConnectorError, createHttp, retryAfterMs } from "./connector/http"
import { fakeHttp } from "./connector/fake-http"
import { authorizeUrl, freshTokens, needsRefresh, newPkce, sameState } from "./connector/oauth"
import { mapOpenAI, openaiAdapter, readCosts, readUsage } from "./connector/openai"
import { anthropicAdapter, chunks, mapAnthropic, readCosts as readAnthropicCosts, readUsage as readAnthropicUsage } from "./connector/anthropic"
import { activity, claudeEnterpriseAdapter, mapClaudeEnterprise, readGroups, weeksOf } from "./connector/claude-enterprise"
import { bindLiveSources, overlayConnections, storedConnections, usableSource } from "./connector/overlay"
import { MissingKeyError, connectorKey, keyHint, open, seal } from "./connector/secret-box"
import { defaultSettings, retryDelayHours, syncWindow } from "./connector/sync"
import { createHash, createVerify, generateKeyPairSync } from "node:crypto"
import { appJwt, githubAppConfig, installUrl, personCanReach } from "./connector/github-app"
import { type CopilotRaw, activeRow, daysOf, githubCopilotAdapter, mapCopilot, readDay, readLines } from "./connector/github-copilot"
import { checkInstall, decodeInstall, decodeResult, encodeInstall, newInstall } from "./connector/github-install"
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
    const raw = await openaiAdapter.fetch("sk-admin-test", window, fakeHttp(http))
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
    assert.deepEqual(syncWindow("2026-12-16", null, false), { from: "2026-06-22", to: "2026-12-17", lastWeek: "2026-12-14", partial: false })
    assert.deepEqual(syncWindow("2026-12-16", "2026-12-07", false), { from: "2026-11-30", to: "2026-12-17", lastWeek: "2026-12-14", partial: false })
    assert.equal(syncWindow("2026-12-16", "2026-12-07", true).from, "2026-06-22", "changed settings fetch every week again")
    assert.equal(syncWindow("2026-12-16", "2025-01-06", false).from, "2026-06-22", "never more than 26 weeks")
  })

  it("splits a long first sync into parts when a connector asks, and carries on from the last week saved", () => {
    const first = syncWindow("2026-12-16", null, false, 13)
    assert.deepEqual(first, { from: "2026-06-22", to: "2026-09-21", lastWeek: "2026-09-14", partial: true })
    const second = syncWindow("2026-12-16", first.lastWeek, false, 13)
    assert.equal(second.from, "2026-09-07", "each part repeats the last week saved, as daily syncs do")
    assert.deepEqual([second.lastWeek, second.partial], ["2026-11-30", true])
    const third = syncWindow("2026-12-16", second.lastWeek, false, 13)
    assert.deepEqual([third.from, third.lastWeek, third.partial], ["2026-11-23", "2026-12-14", false])
    assert.equal(syncWindow("2026-12-16", "2026-12-07", false, 13).partial, false, "a daily sync is never split")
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

/*
 * Anthropic answers below follow the shapes in Anthropic's API reference (Usage and Cost Analytics API, beta,
 * and the Analytics API users report). IDs are made up and no real names or emails appear; replace them with
 * recorded answers once a real organization is connected.
 */
const A_COST = {
  data: [
    { starting_at: "2026-12-07T00:00:00Z", ending_at: "2026-12-08T00:00:00Z", group: { workspace_id: "wrkspc_eng" }, cost: { amount: "41280.000000", currency: "USD", list_amount: "51600.000000", requests: 128 } },
    { starting_at: "2026-12-08T00:00:00Z", ending_at: "2026-12-09T00:00:00Z", group: { workspace_id: null }, cost: { amount: "1000.000000", currency: "USD", list_amount: "1000.000000", requests: 3 } },
    { starting_at: "2026-12-14T00:00:00Z", ending_at: "2026-12-15T00:00:00Z", group: { workspace_id: "wrkspc_eng" }, cost: { amount: "250.500000", currency: "USD", list_amount: "250.500000", requests: 2 } },
  ],
  has_more: false,
  next_page: null,
}
const actor = (id: string) => ({ type: "user_actor", user_id: id, email_address: `${id}@example.test`, name: "Test person", deleted: false })
const A_USAGE = {
  data: [
    { starting_at: "2026-12-07T00:00:00Z", group: { workspace_id: "wrkspc_eng", actor: actor("user_a"), actor_type: "user_actor" }, usage: { requests: 40, total_tokens: 1000 } },
    { starting_at: "2026-12-08T00:00:00Z", group: { workspace_id: "wrkspc_eng", actor: actor("user_a"), actor_type: "user_actor" }, usage: { requests: 2, total_tokens: 10 } },
    { starting_at: "2026-12-08T00:00:00Z", group: { workspace_id: "wrkspc_eng", actor: actor("user_b"), actor_type: "user_actor" }, usage: { requests: 1, total_tokens: 10 } },
    { starting_at: "2026-12-08T00:00:00Z", group: { workspace_id: "wrkspc_eng", actor: { type: "api_actor", api_key_id: "apikey_x" }, actor_type: "api_actor" }, usage: { requests: 900, total_tokens: 10 } },
    { starting_at: "2026-12-09T00:00:00Z", group: { workspace_id: null, actor: actor("user_c"), actor_type: "user_actor" }, usage: { requests: 5, total_tokens: 10 } },
  ],
  has_more: false,
  next_page: null,
}

describe("Anthropic API connector", () => {
  const window = { from: "2026-12-07", to: "2026-12-17" }
  const settings = { tool: "Anthropic API", teamByProject: { wrkspc_eng: "Engineering" } }

  it("turns cents into dollars per week and team, with unmatched and default workspaces company-wide", () => {
    const output = mapAnthropic({ costs: readAnthropicCosts(A_COST.data), usage: [] }, settings, window)
    assert.deepEqual(output.facts.spend, [
      { week: "2026-12-07", team: "Engineering", metric: "spend.tokens", tool: "Anthropic API", value: 412.8, n: null },
      { week: "2026-12-07", team: "", metric: "spend.tokens", tool: "Anthropic API", value: 10, n: null },
      { week: "2026-12-14", team: "Engineering", metric: "spend.tokens", tool: "Anthropic API", value: 2.51, n: null },
    ])
    assert.match(output.notes[0], /1 workspace isn't matched/)
  })

  it("counts people once a week per team, and leaves out API keys and IDs", () => {
    const output = mapAnthropic({ costs: [], usage: readAnthropicUsage(A_USAGE.data) }, settings, window)
    assert.deepEqual(output.facts.usage, [{ week: "2026-12-07", team: "Engineering", metric: "usage.active_users", tool: "Anthropic API", value: 2, n: 2 }])
    assert.ok(!JSON.stringify(output).includes("user_a"), "no person's ID is kept")
  })

  it("says plainly when only API keys made requests", () => {
    const keysOnly = readAnthropicUsage([A_USAGE.data[3]])
    const output = mapAnthropic({ costs: [], usage: keysOnly }, settings, window)
    assert.deepEqual(output.facts.usage, [])
    assert.match(output.notes.join(" "), /API keys rather than signed-in people/)
  })

  it("refuses cost in another currency instead of saving the wrong amount", () => {
    assert.throws(() => readAnthropicCosts([{ ...A_COST.data[0], cost: { amount: "100", currency: "EUR" } }]), /currency/)
  })

  it("asks in parts of at most 31 days, never before January 1, 2026, with the beta header, following pages", async () => {
    assert.deepEqual(chunks({ from: "2025-12-15", to: "2026-02-10" }), [
      { from: "2026-01-01", to: "2026-02-01" },
      { from: "2026-02-01", to: "2026-02-10" },
    ])
    const asked: { url: URL; headers: Record<string, string> }[] = []
    const answers: Record<string, unknown[]> = {
      "analytics/cost": [{ ...A_COST, has_more: true, next_page: "cursor_2" }, A_COST],
      "analytics/usage": [A_USAGE],
    }
    const http = {
      async getJson(url: string, headers: Record<string, string>) {
        const parsed = new URL(url)
        asked.push({ url: parsed, headers })
        return answers[parsed.pathname.replace("/v1/organizations/", "")].shift()
      },
    }
    const raw = await anthropicAdapter.fetch("sk-ant-admin01-test", window, fakeHttp(http))
    assert.equal(raw.costs.length, 6)
    assert.equal(asked[0].headers["anthropic-beta"], "analytics-usage-cost-2026-08-24")
    assert.equal(asked[0].headers["x-api-key"], "sk-ant-admin01-test")
    assert.equal(asked[0].url.searchParams.get("time_bucket_width"), "1d")
    assert.deepEqual(asked[0].url.searchParams.getAll("group_by[]"), ["workspace_id"])
    assert.equal(asked[1].url.searchParams.get("page"), "cursor_2")
    assert.deepEqual(asked[2].url.searchParams.getAll("group_by[]"), ["workspace_id", "actor"])
  })

  it("names the wrong kind of key before asking Anthropic", () => {
    assert.equal(anthropicAdapter.wrongKey?.("sk-ant-admin01-abc"), null)
    assert.match(anthropicAdapter.wrongKey?.("sk-ant-api03-abc") ?? "", /regular API key/)
    assert.match(anthropicAdapter.wrongKey?.("sk-admin-abc") ?? "", /isn't an Anthropic Admin API key/)
    assert.match(openaiAdapter.wrongKey?.("sk-ant-admin01-abc") ?? "", /Anthropic key/)
  })
})

describe("Claude Enterprise connector", () => {
  const groupRow = (id: string, name: string, people: number, messages: number) => ({
    user: null,
    rbac_group_id: id,
    rbac_group_name: name,
    distinct_user_count: people,
    web_search_count: 0,
    chat_metrics: { message_count: messages, distinct_conversation_count: 0 },
    claude_code_metrics: { core_metrics: { commit_count: 0, pull_request_count: 0, lines_of_code: { added_count: 0, removed_count: 0 }, distinct_session_count: 0 } },
  })

  it("counts any kind of activity, from chat to Claude Code", () => {
    assert.equal(activity(groupRow("g", "G", 3, 0)), 0)
    assert.equal(activity(groupRow("g", "G", 3, 5)), 5)
    assert.equal(activity({ claude_code_metrics: { core_metrics: { distinct_session_count: 2 } } }), 2)
  })

  it("saves people per week for matched groups, adds groups matched to one team, and notes the rest", () => {
    const groups = [
      ...readGroups("2026-12-07", [groupRow("rbac_group_eng", "Engineering", 12, 300), groupRow("rbac_group_platform", "Platform", 4, 20), groupRow("rbac_group_sales", "Sales", 9, 50)]),
      ...readGroups("2026-12-14", [groupRow("rbac_group_eng", "Engineering", 3, 0)]),
    ]
    const settings = { tool: "Claude", teamByProject: { rbac_group_eng: "Engineering", rbac_group_platform: "Engineering" } }
    const output = mapClaudeEnterprise({ groups, latest: { week: "2026-12-07", people: 40 } }, settings, { from: "2026-12-07", to: "2026-12-17" })
    assert.deepEqual(output.facts.usage, [
      { week: "2026-12-07", team: "Engineering", metric: "usage.active_users", tool: "Claude", value: 16, n: 16 },
      { week: "2026-12-14", team: "Engineering", metric: "usage.active_users", tool: "Claude", value: 0, n: 0 },
    ])
    assert.match(output.notes[0], /40 people used Claude in the week of Dec 7/)
    assert.match(output.notes[1], /1 group isn't matched/)
  })

  it("asks one rolled-up week at a time, grouped by claude.ai group, from January 1, 2026", async () => {
    assert.deepEqual(weeksOf({ from: "2025-12-29", to: "2026-01-14" }), [
      { week: "2025-12-29", from: "2026-01-01", to: "2026-01-05" },
      { week: "2026-01-05", from: "2026-01-05", to: "2026-01-12" },
      { week: "2026-01-12", from: "2026-01-12", to: "2026-01-14" },
    ])
    const asked: URL[] = []
    const http = {
      async getJson(url: string) {
        const parsed = new URL(url)
        asked.push(parsed)
        if (parsed.searchParams.has("group_by[]")) return { data: [groupRow("rbac_group_eng", "Engineering", 2, 9)], next_page: null }
        return { data: [{ user: { id: "u1" }, chat_metrics: { message_count: 4 } }, { user: { id: "u2" }, chat_metrics: { message_count: 0 } }], next_page: null }
      },
    }
    const raw = await claudeEnterpriseAdapter.fetch("analytics-test-key", { from: "2026-12-07", to: "2026-12-17" }, fakeHttp(http))
    assert.equal(raw.groups.length, 2)
    assert.deepEqual(raw.latest, { week: "2026-12-07", people: 1 })
    assert.equal(asked[0].searchParams.get("starting_date"), "2026-12-07")
    assert.equal(asked[0].searchParams.get("ending_date"), "2026-12-14")
    assert.equal(asked[1].searchParams.get("ending_date"), "2026-12-17")
    assert.equal(asked.length, 3, "one grouped request a week, and one company-wide count")
    assert.ok(!JSON.stringify(raw).includes("u1"), "no person's ID is kept")
  })
})

describe("GitHub Copilot", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString()
  const env = { GITHUB_APP_ID: "123", GITHUB_APP_CLIENT_ID: "Iv23test", GITHUB_APP_CLIENT_SECRET: "secret", GITHUB_APP_SLUG: "harrierstone", GITHUB_APP_PRIVATE_KEY: pem.replace(/\n/g, "\\n") }
  const app = githubAppConfig(env)!
  const settings = { tool: "GitHub Copilot", teamByProject: { platform: "Platform", "platform-oncall": "Platform", lab: "Lab" } }

  it("reads the app's settings, and signs a short app token GitHub accepts", () => {
    assert.ok(app, "a PEM with \\n written out still reads")
    assert.equal(githubAppConfig({ ...env, GITHUB_APP_SLUG: "" }), null)
    assert.equal(githubAppConfig({ ...env, GITHUB_APP_PRIVATE_KEY: "not a key" }), null)
    const now = Date.parse("2026-12-17T10:00:00Z")
    const [head, body, signature] = appJwt(app, now).split(".")
    assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString()), { alg: "RS256", typ: "JWT" })
    const claims = JSON.parse(Buffer.from(body, "base64url").toString())
    assert.equal(claims.iss, "Iv23test")
    assert.equal(claims.iat, now / 1000 - 60, "a minute back, for clock drift")
    assert.ok(claims.exp - now / 1000 <= 600, "GitHub allows ten minutes at most")
    assert.ok(createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, Buffer.from(signature, "base64url")))
    assert.equal(installUrl(app, "abc"), "https://github.com/apps/harrierstone/installations/new?state=abc")
  })

  it("counts a person active on any count or any feature used, and joins each day's teams", () => {
    assert.equal(activeRow({ user_initiated_interaction_count: 0, code_generation_activity_count: 0, used_chat: false }), false)
    assert.equal(activeRow({ user_initiated_interaction_count: 3 }), true)
    assert.equal(activeRow({ used_copilot_code_review_active: true }), true)
    assert.deepEqual(readLines('{"a":1}\n\nnot json\n[1]\n{"b":2}\n'), [{ a: 1 }, { b: 2 }], "blank, broken and non-object lines are skipped")
    const day = readDay("2026-12-08", [{ user_id: 1, user_initiated_interaction_count: 2 }, { user_id: 2 }], [{ user_id: 1, slug: "platform" }, { user_id: 1, slug: "platform" }, { user_id: 2, slug: "lab" }])
    assert.deepEqual(day, { day: "2026-12-08", active: ["1"], teams: { "1": ["platform"], "2": ["lab"] } })
    assert.deepEqual(daysOf({ from: "2026-12-14", to: "2026-12-21" }, "2026-12-17"), ["2026-12-14", "2026-12-15", "2026-12-16"], "only days before today")
    assert.deepEqual(daysOf({ from: "2025-10-08", to: "2025-10-11" }, "2026-12-17"), ["2025-10-10"], "nothing before GitHub's first report")
  })

  it("maps distinct people per roster team per week, and explains who isn't counted", () => {
    const raw: CopilotRaw = {
      days: [
        // Person 1 is in two GitHub teams matched to the same roster team: they count once.
        { day: "2026-12-07", active: ["1", "3"], teams: { "1": ["platform", "platform-oncall"], "2": ["lab"], "3": ["design"] } },
        { day: "2026-12-08", active: ["1", "4"], teams: { "1": ["platform"], "2": ["lab"] } },
      ],
      missing: ["2026-12-15"],
    }
    const out = mapCopilot(raw, settings, { from: "2026-12-07", to: "2026-12-14" })
    assert.deepEqual(
      out.facts.usage?.sort((a, b) => a.team.localeCompare(b.team)),
      [
        { week: "2026-12-07", team: "Lab", metric: "usage.active_users", tool: "GitHub Copilot", value: 0, n: 0 },
        { week: "2026-12-07", team: "Platform", metric: "usage.active_users", tool: "GitHub Copilot", value: 1, n: 1 },
      ],
      "a matched team in the report gets a value even when nobody in it used Copilot",
    )
    assert.ok(out.notes.some((note) => /^3 people used GitHub Copilot in the week of Dec 7/.test(note)))
    assert.ok(out.notes.some((note) => /^1 of them wasn't in a team GitHub reports/.test(note) && /fewer than 5/.test(note)))
    assert.ok(out.notes.some((note) => /^1 GitHub team isn't matched/.test(note)))
    assert.ok(out.notes.some((note) => /no report for 1 day, the latest Dec 15/.test(note)))
  })

  it("lets a person connect only an installation their own GitHub account can reach", async () => {
    const asked: string[] = []
    const reach = (ids: number[]) =>
      fakeHttp({
        async postJson(url, _headers, body) {
          asked.push(url)
          assert.deepEqual(body, { client_id: "Iv23test", client_secret: "secret", code: "code123" })
          return { access_token: "ghu_person" }
        },
        async getJson(url, headers) {
          assert.equal(headers.authorization, "Bearer ghu_person")
          assert.match(url, /\/user\/installations\?per_page=100&page=1$/)
          return { total_count: ids.length, installations: ids.map((id) => ({ id })) }
        },
      })
    assert.equal(await personCanReach(app, reach([555, 777]), "code123", "777"), true)
    assert.equal(await personCanReach(app, reach([555]), "code123", "777"), false, "a faked installation ID is refused")
    assert.equal(await personCanReach(app, reach([777]), "code123", "777 OR 1"), false)
    assert.equal(asked[0], "https://github.com/login/oauth/access_token")
    const refused = fakeHttp({ postJson: async () => ({ error: "bad_verification_code" }) })
    assert.equal(await personCanReach(app, refused, "code123", "777"), false)
  })

  it("finishes an install only from the browser that started it, with GitHub's proof", async () => {
    const now = Date.parse("2026-12-17T10:00:00Z")
    const start = newInstall("t".repeat(43), now)
    assert.deepEqual(decodeInstall(encodeInstall(start), now + 60_000), start)
    assert.equal(decodeInstall(encodeInstall(start), now + 31 * 60_000), null, "an install left half an hour is dropped")
    assert.equal(newInstall("../../evil", now).link, null)
    const ok = fakeHttp({ postJson: async () => ({ access_token: "ghu_person" }), getJson: async () => ({ installations: [{ id: 777 }] }) })
    const query: { code: string | null; installationId: string | null; setupAction: string | null; state: string | null; error: string | null } = { code: "code123", installationId: "777", setupAction: "install", state: start.state, error: null }
    assert.deepEqual(await checkInstall(app, ok, start, query), { ok: true, installationId: "777" })
    assert.deepEqual(await checkInstall(app, ok, start, { ...query, state: null }), { ok: true, installationId: "777" }, "GitHub may not echo the state")
    const fail = async (startValue: typeof start | null, changed: Partial<typeof query>) => {
      const result = await checkInstall(app, ok, startValue, { ...query, ...changed })
      assert.equal(result.ok, false)
      return result.ok ? "" : result.message
    }
    assert.match(await fail(null, {}), /another browser/)
    assert.match(await fail(start, { state: "other" }), /didn't start here/)
    assert.match(await fail(start, { error: "access_denied" }), /cancelled/)
    assert.match(await fail(start, { setupAction: "request", installationId: null }), /owners/)
    assert.match(await fail(start, { code: null }), /can't confirm/)
    assert.match(await fail(start, { installationId: "abc" }), /didn't send back an installation/)
    assert.deepEqual(decodeResult(Buffer.from(JSON.stringify({ ok: true, message: "Connected." })).toString("base64url")), { ok: true, message: "Connected." })
    assert.equal(decodeResult("%%%"), null)
  })

  it("fetches each day's two reports through their signed links, sending no token to the links", async () => {
    const previous = process.env
    process.env = { ...previous, ...env }
    try {
      const downloads: { url: string; headers: Record<string, string> }[] = []
      const tokenHeaders: Record<string, string>[] = []
      const http = fakeHttp({
        async getJson(url, headers) {
          const path = new URL(url).pathname
          if (path === "/app/installations/777") return { account: { login: "acme", type: "Organization" }, suspended_at: null }
          tokenHeaders.push(headers)
          const day = new URL(url).searchParams.get("day")
          if (day === "2026-12-09") throw new ConnectorError("vendor", "GitHub refused the request (error 404).", 404)
          const kind = path.endsWith("users-1-day") ? "users" : "teams"
          return { download_links: [`https://files.example/${kind}-${day}.ndjson?sig=1`], report_day: day }
        },
        async postJson(url) {
          assert.equal(url, "https://api.github.com/app/installations/777/access_tokens")
          return { token: "ghs_install" }
        },
        async getText(url, headers) {
          downloads.push({ url, headers })
          return url.includes("/users-")
            ? '{"user_id":1,"user_initiated_interaction_count":4}\n{"user_id":2,"user_initiated_interaction_count":0}\n'
            : '{"user_id":1,"slug":"platform"}\n'
        },
      })
      const raw = await githubCopilotAdapter.fetch("777", { from: "2026-12-07", to: "2026-12-10" }, http)
      assert.deepEqual(raw.missing, ["2026-12-09"])
      assert.deepEqual(raw.days.map((day) => day.day).sort(), ["2026-12-07", "2026-12-08"])
      assert.deepEqual(raw.days[0].active, ["1"])
      assert.ok(downloads.every((item) => Object.keys(item.headers).length === 0), "signed links get no token")
      assert.ok(tokenHeaders.every((headers) => headers.authorization === "Bearer ghs_install" && headers["x-github-api-version"] === "2026-03-10"))
      assert.equal(tokenHeaders.length, 5, "two reports a day, and none for a day GitHub has no users report")

      const off = fakeHttp({
        getJson: async (url) => {
          if (new URL(url).pathname.startsWith("/app/")) return { account: { login: "acme", type: "Organization" } }
          throw new ConnectorError("vendor", "x", 404)
        },
        postJson: async () => ({ token: "ghs_install" }),
      })
      await assert.rejects(githubCopilotAdapter.fetch("777", { from: "2026-11-02", to: "2026-11-05" }, off), /usage metrics policy/)
    } finally {
      process.env = previous
    }
  })

  it("checks a new installation: an organization, Copilot reports turned on, and its teams", async () => {
    const previous = process.env
    process.env = { ...previous, ...env }
    try {
      const install = (type: string, reports: () => unknown) =>
        fakeHttp({
          async getJson(url) {
            const path = new URL(url).pathname
            if (path.startsWith("/app/installations/")) return { account: { login: "acme", type }, suspended_at: null }
            if (path.endsWith("/organization-28-day/latest")) return reports()
            const page = Number(new URL(url).searchParams.get("page"))
            return page === 1 ? [{ slug: "platform", name: "Platform" }, { slug: "lab", name: "Lab" }] : []
          },
          postJson: async () => ({ token: "ghs_install" }),
        })
      const found = await githubCopilotAdapter.test("777", install("Organization", () => ({ download_links: [] })))
      assert.equal(found.label, "GitHub organization acme, 2 teams")
      assert.deepEqual(found.discovered.projects, [{ id: "lab", name: "Lab" }, { id: "platform", name: "Platform" }])
      await assert.rejects(githubCopilotAdapter.test("777", install("User", () => ({}))), /personal GitHub account/)
      await assert.rejects(
        githubCopilotAdapter.test("777", install("Organization", () => {
          throw new ConnectorError("vendor", "x", 404)
        })),
        /usage metrics policy is off/,
      )
      await assert.rejects(
        githubCopilotAdapter.test("777", install("Organization", () => {
          throw new ConnectorError("permission", "x", 403, "organization_copilot_metrics=read")
        })),
        /accept the app's requested permissions.*It needs: organization_copilot_metrics=read/,
      )
      await assert.rejects(
        githubCopilotAdapter.test("777", install("Organization", () => {
          throw new ConnectorError("permission", "x", 403, "organization_copilot_metrics=read", "The 'Copilot usage metrics' policy must be enabled to use this API")
        })),
        /usage metrics policy is off/,
        "GitHub's own reason wins over its permission header",
      )
      const removed = fakeHttp({ getJson: async () => { throw new ConnectorError("vendor", "x", 404) } })
      await assert.rejects(githubCopilotAdapter.test("777", removed), /removed from this GitHub organization/)
    } finally {
      process.env = previous
    }
  })

  it("reads GitHub's permission header and its rate limit on a 403, and a delete of something already gone is done", async () => {
    const http = (responses: (Response | Error)[]) => {
      const queue = [...responses]
      return createHttp({
        vendor: "GitHub",
        fetch: (async () => {
          const next = queue.shift()!
          if (next instanceof Error) throw next
          return next
        }) as typeof fetch,
        sleep: async () => {},
        now: () => 0,
      })
    }
    await assert.rejects(
      http([answer(403, {}, { "x-accepted-github-permissions": "members=read" })]).getJson("https://x", {}),
      (error: ConnectorError) => error.kind === "permission" && error.neededPermission === "members=read",
    )
    assert.deepEqual(await http([answer(403, {}, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1" }), answer(200, { ok: 1 })]).getJson("https://x", {}), { ok: 1 })
    await assert.rejects(
      http([answer(403, { message: "The 'Copilot usage metrics' policy must be enabled to use this API" }, { "x-accepted-github-permissions": "organization_copilot_metrics=read" })]).getJson("https://x", {}),
      (error: ConnectorError) => /policy must be enabled/.test(error.vendorMessage ?? ""),
    )
    await http([answer(404)]).delete("https://x", {})
    assert.equal(await http([new Response("a\nb", { status: 200 })]).getText("https://x", {}), "a\nb")
  })
})

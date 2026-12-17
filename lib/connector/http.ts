/*
 * HTTP for connectors: JSON requests with retries. Rate limits (429) wait the time the vendor asks for,
 * server errors and network failures back off, and every wait fits inside the run's time budget.
 * Errors come back as ConnectorError with a plain message for the sync log.
 */

export type ConnectorErrorKind = "auth" | "permission" | "rate_limit" | "vendor" | "network" | "bad_response" | "time"

export class ConnectorError extends Error {
  constructor(
    readonly kind: ConnectorErrorKind,
    message: string,
    /** The HTTP status, when the vendor answered with an error. */
    readonly status?: number,
    /** GitHub's X-Accepted-GitHub-Permissions on a refusal: the permission the request needed. */
    readonly neededPermission?: string | null,
    /** The vendor's own reason on a refusal, from a JSON body's message, for adapters to tell cases apart. */
    readonly vendorMessage?: string | null,
  ) {
    super(message)
  }
}

export interface Http {
  getJson(url: string, headers: Record<string, string>): Promise<unknown>
  /** POST with a JSON body, or none. */
  postJson(url: string, headers: Record<string, string>, body?: unknown): Promise<unknown>
  /** DELETE; a 404 counts as done. */
  delete(url: string, headers: Record<string, string>): Promise<void>
  /** A file as text, such as a report at a signed download link. */
  getText(url: string, headers: Record<string, string>): Promise<string>
}

export interface HttpOptions {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  /** When the run must stop, in epoch milliseconds. */
  deadline?: number
  /** Back-off before each retry of a server or network error. */
  backoff?: number[]
  vendor: string
}

export const DEFAULT_BACKOFF = [1_000, 4_000, 15_000]
/** A vendor that asks to wait longer than this is treated as failed for this run; the next sync tries again. */
export const MAX_RATE_WAIT = 60_000

/** Seconds or an HTTP date in Retry-After, as milliseconds. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const at = Date.parse(header)
  return Number.isFinite(at) ? Math.max(0, at - now) : null
}

export function createHttp(options: HttpOptions): Http {
  const doFetch = options.fetch ?? fetch
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = options.now ?? Date.now
  const backoff = options.backoff ?? DEFAULT_BACKOFF
  const vendor = options.vendor

  async function wait(ms: number) {
    if (options.deadline != null && now() + ms > options.deadline) {
      throw new ConnectorError("time", `${vendor} was slow to answer, so this sync stopped. The next sync picks up from here.`)
    }
    await sleep(ms)
  }

  async function call(url: string, init: { method: string; headers: Record<string, string>; body?: string }, okWhen404 = false): Promise<Response | null> {
    let serverTries = 0
    let rateTries = 0
    for (;;) {
      let response: Response
      try {
        response = await doFetch(url, init)
      } catch {
        if (serverTries >= backoff.length) throw new ConnectorError("network", `HarrierStone couldn't reach ${vendor}. The next sync tries again.`)
        await wait(backoff[serverTries++])
        continue
      }
      if (response.ok) return response
      if (okWhen404 && response.status === 404) return null
      const needed = response.headers.get("x-accepted-github-permissions")
      if (response.status === 401) throw new ConnectorError("auth", `${vendor} refused the key. Check it is the whole key and hasn't been revoked.`, 401)
      if (response.status === 403 && response.headers.get("x-ratelimit-remaining") !== "0") {
        throw new ConnectorError("permission", `${vendor} says the key can't read this. Check the key was made by an admin with read access to usage and costs.`, 403, needed, await reason(response))
      }
      if (response.status === 429 || response.status === 403) {
        const reset = Number(response.headers.get("x-ratelimit-reset"))
        const untilReset = Number.isFinite(reset) && reset > 0 ? reset * 1000 - now() : null
        const asked = retryAfterMs(response.headers.get("retry-after"), now()) ?? untilReset ?? backoff[Math.min(rateTries, backoff.length - 1)]
        if (rateTries >= 3 || asked > MAX_RATE_WAIT) throw new ConnectorError("rate_limit", `${vendor} asked HarrierStone to slow down. The next sync tries again.`, response.status)
        rateTries++
        await wait(Math.max(0, asked))
        continue
      }
      if (response.status >= 500) {
        if (serverTries >= backoff.length) throw new ConnectorError("vendor", `${vendor} had a problem on its side (error ${response.status}). The next sync tries again.`, response.status)
        await wait(backoff[serverTries++])
        continue
      }
      throw new ConnectorError("vendor", `${vendor} refused the request (error ${response.status}).`, response.status, needed, await reason(response))
    }
  }

  async function reason(response: Response): Promise<string | null> {
    try {
      const body = (await response.json()) as { message?: unknown; error?: { message?: unknown } }
      const message = typeof body?.message === "string" ? body.message : typeof body?.error?.message === "string" ? body.error.message : null
      return message ? message.slice(0, 300) : null
    } catch {
      return null
    }
  }

  async function json(response: Response): Promise<unknown> {
    try {
      return await response.json()
    } catch {
      throw new ConnectorError("bad_response", `${vendor} sent an answer HarrierStone couldn't read.`)
    }
  }

  return {
    async getJson(url, headers) {
      return json((await call(url, { method: "GET", headers: { accept: "application/json", ...headers } }))!)
    },
    async postJson(url, headers, body) {
      const init = { method: "POST", headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }
      return json((await call(url, init))!)
    },
    async delete(url, headers) {
      await call(url, { method: "DELETE", headers: { accept: "application/json", ...headers } }, true)
    },
    async getText(url, headers) {
      const response = (await call(url, { method: "GET", headers }))!
      try {
        return await response.text()
      } catch {
        throw new ConnectorError("bad_response", `${vendor} sent a file HarrierStone couldn't read.`)
      }
    },
  }
}

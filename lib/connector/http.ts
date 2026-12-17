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
  ) {
    super(message)
  }
}

export interface Http {
  getJson(url: string, headers: Record<string, string>): Promise<unknown>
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

  return {
    async getJson(url, headers) {
      let serverTries = 0
      let rateTries = 0
      for (;;) {
        let response: Response
        try {
          response = await doFetch(url, { headers: { accept: "application/json", ...headers } })
        } catch {
          if (serverTries >= backoff.length) throw new ConnectorError("network", `HarrierStone couldn't reach ${vendor}. The next sync tries again.`)
          await wait(backoff[serverTries++])
          continue
        }
        if (response.ok) {
          try {
            return await response.json()
          } catch {
            throw new ConnectorError("bad_response", `${vendor} sent an answer HarrierStone couldn't read.`)
          }
        }
        if (response.status === 401) throw new ConnectorError("auth", `${vendor} refused the key. Check it is the whole key and hasn't been revoked.`)
        if (response.status === 403) throw new ConnectorError("permission", `${vendor} says the key can't read this. Check the key was made by an admin with read access to usage and costs.`)
        if (response.status === 429) {
          const asked = retryAfterMs(response.headers.get("retry-after"), now()) ?? backoff[Math.min(rateTries, backoff.length - 1)]
          if (rateTries >= 3 || asked > MAX_RATE_WAIT) throw new ConnectorError("rate_limit", `${vendor} asked HarrierStone to slow down. The next sync tries again.`)
          rateTries++
          await wait(asked)
          continue
        }
        if (response.status >= 500) {
          if (serverTries >= backoff.length) throw new ConnectorError("vendor", `${vendor} had a problem on its side (error ${response.status}). The next sync tries again.`)
          await wait(backoff[serverTries++])
          continue
        }
        throw new ConnectorError("vendor", `${vendor} refused the request (error ${response.status}).`)
      }
    },
  }
}

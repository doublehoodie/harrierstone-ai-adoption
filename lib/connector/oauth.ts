import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

/*
 * Sign-in connections (OAuth 2.0 with PKCE). The state value ties the vendor's answer to the person who started,
 * PKCE ties the code to this server, and tokens refresh shortly before they expire. Stage 5 connectors use this;
 * the tokens are sealed like any other key.
 */

export interface OAuthProvider {
  authorizeUrl: string
  tokenUrl: string
  clientId: string
  clientSecret: string
  scopes: string[]
}

export interface OAuthTokens {
  accessToken: string
  refreshToken: string | null
  /** Epoch milliseconds. */
  expiresAt: number | null
}

/** Refresh this long before a token runs out, so a sync never starts with one about to expire. */
export const REFRESH_EARLY_MS = 5 * 60_000

export function newState(): string {
  return randomBytes(24).toString("base64url")
}

export function sameState(expected: string, received: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(received)
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b)
}

export function newPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url")
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") }
}

export function authorizeUrl(provider: OAuthProvider, input: { redirectUri: string; state: string; challenge: string; extra?: Record<string, string> }): string {
  const url = new URL(provider.authorizeUrl)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", provider.clientId)
  url.searchParams.set("redirect_uri", input.redirectUri)
  url.searchParams.set("scope", provider.scopes.join(" "))
  url.searchParams.set("state", input.state)
  url.searchParams.set("code_challenge", input.challenge)
  url.searchParams.set("code_challenge_method", "S256")
  for (const [key, value] of Object.entries(input.extra ?? {})) url.searchParams.set(key, value)
  return url.toString()
}

type TokenAnswer = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown }

function readTokens(body: TokenAnswer, now: number, previousRefresh: string | null): OAuthTokens {
  if (typeof body.access_token !== "string" || body.access_token.length === 0) {
    const reason = typeof body.error_description === "string" ? body.error_description : typeof body.error === "string" ? body.error : "no access token"
    throw new Error(`The sign-in didn't finish: ${reason}.`)
  }
  const seconds = typeof body.expires_in === "number" ? body.expires_in : Number(body.expires_in)
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : previousRefresh,
    expiresAt: Number.isFinite(seconds) && seconds > 0 ? now + seconds * 1000 : null,
  }
}

async function postToken(provider: OAuthProvider, form: Record<string, string>, doFetch: typeof fetch): Promise<TokenAnswer> {
  const response = await doFetch(provider.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: provider.clientId, client_secret: provider.clientSecret, ...form }).toString(),
  })
  return ((await response.json().catch(() => ({}))) ?? {}) as TokenAnswer
}

export async function exchangeCode(
  provider: OAuthProvider,
  input: { code: string; verifier: string; redirectUri: string },
  options: { fetch?: typeof fetch; now?: number } = {},
): Promise<OAuthTokens> {
  const body = await postToken(
    provider,
    { grant_type: "authorization_code", code: input.code, code_verifier: input.verifier, redirect_uri: input.redirectUri },
    options.fetch ?? fetch,
  )
  return readTokens(body, options.now ?? Date.now(), null)
}

export function needsRefresh(tokens: OAuthTokens, now: number): boolean {
  return tokens.expiresAt != null && tokens.expiresAt - now <= REFRESH_EARLY_MS
}

/** Returns fresh tokens when these are about to expire, or the same ones. The caller seals and stores what changed. */
export async function freshTokens(provider: OAuthProvider, tokens: OAuthTokens, options: { fetch?: typeof fetch; now?: number } = {}): Promise<OAuthTokens> {
  const now = options.now ?? Date.now()
  if (!needsRefresh(tokens, now)) return tokens
  if (!tokens.refreshToken) throw new Error("The sign-in has expired. Sign in again to reconnect.")
  const body = await postToken(provider, { grant_type: "refresh_token", refresh_token: tokens.refreshToken }, options.fetch ?? fetch)
  return readTokens(body, now, tokens.refreshToken)
}

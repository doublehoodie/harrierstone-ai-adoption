import { createPrivateKey, createSign, type KeyObject } from "node:crypto"
import { ConnectorError, type Http } from "./http"

/*
 * The HarrierStone GitHub App. A client's organization owner installs it; HarrierStone stores only the
 * installation ID. Each sync signs a short app token (a JWT, RS256, with the app's private key) and swaps it
 * for a one-hour installation token. GitHub warns that an installation ID on the way back from GitHub can be
 * faked, so connecting also checks, with the installing person's own short-lived token, that they can reach it.
 */

export const GITHUB_API = "https://api.github.com"
export const GITHUB_API_VERSION = "2026-03-10"
const OAUTH_TOKEN_URL = "https://github.com/login/oauth/access_token"

export interface GithubAppConfig {
  appId: string
  clientId: string
  clientSecret: string
  slug: string
  privateKey: KeyObject
}

/** The app's settings from the environment, or null when any is missing or the key can't be read. */
export function githubAppConfig(env: Record<string, string | undefined> = process.env): GithubAppConfig | null {
  const appId = env.GITHUB_APP_ID?.trim()
  const clientId = env.GITHUB_APP_CLIENT_ID?.trim()
  const clientSecret = env.GITHUB_APP_CLIENT_SECRET?.trim()
  const slug = env.GITHUB_APP_SLUG?.trim()
  const pem = env.GITHUB_APP_PRIVATE_KEY
  if (!appId || !clientId || !clientSecret || !slug || !pem) return null
  try {
    // Settings stores often keep a PEM on one line with \n written out.
    return { appId, clientId, clientSecret, slug, privateKey: createPrivateKey(pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem) }
  } catch {
    return null
  }
}

/** The app token: RS256, issued a minute back for clock drift, good for nine minutes (GitHub allows ten). */
export function appJwt(config: GithubAppConfig, nowMs: number): string {
  const now = Math.floor(nowMs / 1000)
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 9 * 60, iss: config.clientId })}`
  const signature = createSign("RSA-SHA256").update(unsigned).sign(config.privateKey).toString("base64url")
  return `${unsigned}.${signature}`
}

export function githubHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": GITHUB_API_VERSION }
}

/** Where the client installs the app. GitHub keeps the state value through the install. */
export function installUrl(config: GithubAppConfig, state: string): string {
  return `https://github.com/apps/${encodeURIComponent(config.slug)}/installations/new?state=${encodeURIComponent(state)}`
}

/** Installation IDs are whole numbers. Anything else in the stored key or on the way back is refused. */
export function validInstallationId(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value)
}

export interface Installation {
  account: string
  accountType: string
  suspended: boolean
}

const GONE = "The HarrierStone app was removed from this GitHub organization. Connect again to resume syncing."

/** What the installation is: the organization it's on, and whether it's suspended. */
export async function readInstallation(config: GithubAppConfig, http: Http, installationId: string, nowMs: number): Promise<Installation> {
  if (!validInstallationId(installationId)) throw new ConnectorError("auth", GONE)
  let answer: unknown
  try {
    answer = await http.getJson(`${GITHUB_API}/app/installations/${installationId}`, githubHeaders(appJwt(config, nowMs)))
  } catch (error) {
    throw gone(error)
  }
  const body = answer as { account?: { login?: unknown; type?: unknown }; suspended_at?: unknown }
  if (typeof body?.account?.login !== "string") throw new ConnectorError("bad_response", "GitHub sent an answer HarrierStone couldn't read.")
  return { account: body.account.login, accountType: typeof body.account.type === "string" ? body.account.type : "", suspended: body.suspended_at != null }
}

/** A one-hour token that reads as the installation. */
export async function installationToken(config: GithubAppConfig, http: Http, installationId: string, nowMs: number): Promise<string> {
  if (!validInstallationId(installationId)) throw new ConnectorError("auth", GONE)
  let answer: unknown
  try {
    answer = await http.postJson(`${GITHUB_API}/app/installations/${installationId}/access_tokens`, githubHeaders(appJwt(config, nowMs)))
  } catch (error) {
    throw gone(error)
  }
  const token = (answer as { token?: unknown })?.token
  if (typeof token !== "string" || !token) throw new ConnectorError("bad_response", "GitHub sent an answer HarrierStone couldn't read.")
  return token
}

/** A removed or suspended installation answers 404 or 403; the app's own key being wrong answers 401. */
function gone(error: unknown): unknown {
  if (!(error instanceof ConnectorError)) return error
  if (error.status === 404) return new ConnectorError("auth", GONE, 404)
  if (error.status === 403) return new ConnectorError("auth", "The HarrierStone app is suspended in this GitHub organization. An owner can unsuspend it in the organization's GitHub App settings.", 403)
  if (error.status === 401) return new ConnectorError("auth", "GitHub didn't accept HarrierStone's app credentials. HarrierStone has been told.", 401)
  return error
}

/**
 * Swaps the code from GitHub for the installing person's token, then checks that installation is one they can
 * reach. The token is used only here and never stored.
 */
export async function personCanReach(config: GithubAppConfig, http: Http, code: string, installationId: string): Promise<boolean> {
  if (!validInstallationId(installationId) || !/^[A-Za-z0-9_-]{4,100}$/.test(code)) return false
  const answer = (await http.postJson(OAUTH_TOKEN_URL, {}, { client_id: config.clientId, client_secret: config.clientSecret, code })) as { access_token?: unknown }
  const token = answer?.access_token
  if (typeof token !== "string" || !token) return false
  for (let page = 1; page <= 10; page++) {
    const list = (await http.getJson(`${GITHUB_API}/user/installations?per_page=100&page=${page}`, githubHeaders(token))) as { installations?: { id?: unknown }[] }
    const items = Array.isArray(list?.installations) ? list.installations : []
    if (items.some((item) => String(item?.id) === installationId)) return true
    if (items.length < 100) return false
  }
  return false
}

/** Removes the app from the organization, for a clean disconnect. Already removed counts as done. */
export async function uninstall(config: GithubAppConfig, http: Http, installationId: string, nowMs: number): Promise<void> {
  if (!validInstallationId(installationId)) return
  await http.delete(`${GITHUB_API}/app/installations/${installationId}`, githubHeaders(appJwt(config, nowMs)))
}

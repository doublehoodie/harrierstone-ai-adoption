import { newState, sameState } from "./oauth"
import { personCanReach, validInstallationId, type GithubAppConfig } from "./github-app"
import type { Http } from "./http"

/*
 * The install round trip for the HarrierStone GitHub App. Starting sets a short cookie with a random state and,
 * for a connect link, the link's token; GitHub sends the person back with the installation ID and a code.
 * Finishing needs that cookie in the same browser, a matching state when GitHub returns one, and proof from
 * GitHub, through the person's own token, that they can reach the installation. Only then does it connect.
 */

export const INSTALL_COOKIE = "hs_github_install"
export const RESULT_COOKIE = "hs_github_result"
/** How long someone has to finish installing on GitHub. */
export const INSTALL_MINUTES = 30

export interface InstallStart {
  state: string
  /** A connect link's token, when someone without an account is connecting. */
  link: string | null
  /** Epoch milliseconds. */
  at: number
}

export function newInstall(link: string | null, now: number): InstallStart {
  return { state: newState(), link: link && /^[A-Za-z0-9_-]{32,200}$/.test(link) ? link : null, at: now }
}

export function encodeInstall(start: InstallStart): string {
  return Buffer.from(JSON.stringify(start)).toString("base64url")
}

export function decodeInstall(value: string | undefined, now: number): InstallStart | null {
  if (!value || value.length > 1000) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<InstallStart>
    if (typeof parsed.state !== "string" || typeof parsed.at !== "number") return null
    if (now - parsed.at > INSTALL_MINUTES * 60_000 || parsed.at > now + 60_000) return null
    const link = typeof parsed.link === "string" && /^[A-Za-z0-9_-]{32,200}$/.test(parsed.link) ? parsed.link : null
    return { state: parsed.state, link, at: parsed.at }
  } catch {
    return null
  }
}

/** The answer the callback left for the page it sends the person back to. */
export function decodeResult(value: string | undefined): { ok: boolean; message: string } | null {
  if (!value || value.length > 4000) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { ok?: unknown; message?: unknown }
    return typeof parsed.message === "string" ? { ok: parsed.ok === true, message: parsed.message.slice(0, 1000) } : null
  } catch {
    return null
  }
}

export type InstallCheck = { ok: true; installationId: string } | { ok: false; message: string }

/** Everything short of connecting: the cookie, the state, what GitHub sent, and whether the person can reach it. */
export async function checkInstall(
  app: GithubAppConfig,
  http: Http,
  start: InstallStart | null,
  query: { code: string | null; installationId: string | null; setupAction: string | null; state: string | null; error: string | null },
): Promise<InstallCheck> {
  if (!start) return { ok: false, message: "The GitHub install took too long or started in another browser. Start again from HarrierStone." }
  if (query.state && !sameState(start.state, query.state)) return { ok: false, message: "This GitHub install didn't start here. Start again from HarrierStone." }
  if (query.error) return { ok: false, message: "GitHub authorization was cancelled, so nothing was connected. Start again to connect." }
  if (query.setupAction === "request") {
    return { ok: false, message: "GitHub sent your request to the organization's owners. Once an owner approves it, connect again from HarrierStone." }
  }
  if (!validInstallationId(query.installationId)) return { ok: false, message: "GitHub didn't send back an installation. Start again and install the app on the organization." }
  if (!query.code) {
    return { ok: false, message: "GitHub didn't ask you to authorize HarrierStone, so HarrierStone can't confirm you manage this organization. Start again from HarrierStone." }
  }
  let reachable = false
  try {
    reachable = await personCanReach(app, http, query.code, query.installationId)
  } catch {
    return { ok: false, message: "HarrierStone couldn't confirm the install with GitHub. Start again in a minute." }
  }
  if (!reachable) return { ok: false, message: "Your GitHub account can't reach that installation, so nothing was connected. An owner of the organization should connect." }
  return { ok: true, installationId: query.installationId }
}

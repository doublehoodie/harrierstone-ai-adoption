import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { connectLive } from "@/lib/connector/app"
import { githubAppConfig } from "@/lib/connector/github-app"
import { INSTALL_COOKIE, RESULT_COOKIE, checkInstall, decodeInstall } from "@/lib/connector/github-install"
import { createHttp } from "@/lib/connector/http"
import { redeemInvite } from "@/lib/connector/redeem"
import { connectorKey, hasConnectorKey } from "@/lib/connector/secret-box"
import { realDeps } from "@/lib/connector/sync"
import { database } from "@/lib/db"
import { guard } from "@/lib/store"

/*
 * GitHub sends the person back here after installing the HarrierStone app and authorizing it. The install is
 * checked (lib/connector/github-install.ts), then connected and synced like any other connector. The answer is
 * shown on the page they started from, through a short cookie, so no message text travels in the address.
 */
export const dynamic = "force-dynamic"
export const maxDuration = 60

const ADAPTER = "github-copilot"

export async function GET(request: Request) {
  const url = new URL(request.url)
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${INSTALL_COOKIE}=`))
    ?.slice(INSTALL_COOKIE.length + 1)
  const start = decodeInstall(cookie, Date.now())
  const target = start?.link ? `/connect/${encodeURIComponent(start.link)}?github=1` : "/data?github=1#connections"

  const finish = (ok: boolean, message: string) => {
    const response = NextResponse.redirect(new URL(target, url.origin), { headers: { "cache-control": "no-store" } })
    response.cookies.set(INSTALL_COOKIE, "", { path: "/api/github", maxAge: 0 })
    response.cookies.set(RESULT_COOKIE, Buffer.from(JSON.stringify({ ok, message })).toString("base64url"), {
      httpOnly: true,
      secure: url.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 120,
    })
    return response
  }

  const app = githubAppConfig()
  if (!app || !hasConnectorKey()) {
    console.error("GitHub install returned, but the GitHub App settings or the connector key are missing or unreadable")
    return finish(false, "HarrierStone's GitHub App isn't set up on this server yet. HarrierStone has been told.")
  }
  const deadline = Date.now() + 45_000
  const check = await checkInstall(app, createHttp({ vendor: "GitHub", deadline: Date.now() + 15_000 }), start, {
    code: url.searchParams.get("code"),
    installationId: url.searchParams.get("installation_id"),
    setupAction: url.searchParams.get("setup_action"),
    state: url.searchParams.get("state"),
    error: url.searchParams.get("error"),
  })
  if (!check.ok) return finish(false, check.message)

  if (start?.link) {
    const result = await redeemInvite(database(), realDeps(connectorKey()), { token: start.link, key: check.installationId, deadline })
    return finish(result.ok, result.message)
  }

  const denied = await guard("company.connections")
  if (denied) return finish(false, denied.error)
  const result = await connectLive(ADAPTER, check.installationId)
  revalidatePath("/data")
  if (!result.ok) return finish(false, result.error)
  const sync = result.sync
  const saved = !sync.ok
    ? `The first sync failed: ${sync.error}`
    : sync.valuesSaved === 0
      ? "No activity in these weeks yet."
      : `${sync.valuesSaved} value${sync.valuesSaved === 1 ? "" : "s"} saved.`
  return finish(true, ["Connected GitHub Copilot.", saved, ...(sync.ok ? sync.notes : [])].join(" "))
}

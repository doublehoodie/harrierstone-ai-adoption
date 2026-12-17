import { NextResponse } from "next/server"
import { githubAppConfig, installUrl } from "@/lib/connector/github-app"
import { INSTALL_COOKIE, INSTALL_MINUTES, encodeInstall, newInstall } from "@/lib/connector/github-install"
import { inviteState } from "@/lib/connector/redeem"
import { database } from "@/lib/db"
import { guard } from "@/lib/store"

/*
 * Sends someone to GitHub to install the HarrierStone app. An owner starts from the Data page or a canvas block;
 * someone with a connect link starts from the link's page (?link=token). The callback finishes.
 */
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const url = new URL(request.url)
  const link = url.searchParams.get("link")
  const back = (path: string) => NextResponse.redirect(new URL(path, url.origin), { headers: { "cache-control": "no-store" } })
  const app = githubAppConfig()
  if (link) {
    const state = await inviteState(database(), link, new Date())
    if (state.state !== "open" || state.adapterId !== "github-copilot" || !app) return back(`/connect/${encodeURIComponent(link)}`)
  } else {
    if (!app) return back("/data")
    const denied = await guard("company.connections")
    if (denied) return back("/data")
  }
  const start = newInstall(link, Date.now())
  const response = NextResponse.redirect(installUrl(app!, start.state), { headers: { "cache-control": "no-store" } })
  response.cookies.set(INSTALL_COOKIE, encodeInstall(start), {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax",
    path: "/api/github",
    maxAge: INSTALL_MINUTES * 60,
  })
  return response
}

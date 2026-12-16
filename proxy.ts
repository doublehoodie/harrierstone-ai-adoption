import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { SESSION_COOKIE, isProductPath, productGate } from "@/lib/access-token"
import { refreshSession } from "@/lib/supabase/proxy"

/**
 * Keeps the Supabase sign-in fresh, and keeps product routes closed unless the visitor is a signed-in member
 * or has a guest visit. Local development stays open.
 */
export async function proxy(request: NextRequest) {
  const { response, userId } = await refreshSession(request)
  if (!isProductPath(request.nextUrl.pathname)) return response
  const gate = productGate(request.nextUrl.pathname, request.cookies.get(SESSION_COOKIE)?.value, process.env.NODE_ENV ?? "production", userId != null)
  if (!gate) return response
  const url = request.nextUrl.clone()
  url.pathname = gate
  url.search = ""
  url.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`)
  const redirect = NextResponse.redirect(url)
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

export const config = {
  matcher: [
    "/studies",
    "/studies/:path*",
    "/rollouts",
    "/rollouts/:path*",
    "/baseline",
    "/baseline/:path*",
    "/renewals",
    "/renewals/:path*",
    "/settings",
    "/settings/:path*",
    "/notice",
    "/notice/:path*",
    "/samples",
    "/samples/:path*",
    "/admin",
    "/admin/:path*",
    "/data",
    "/data/:path*",
    "/invite/:path*",
    "/signin",
    "/auth/:path*",
  ],
}

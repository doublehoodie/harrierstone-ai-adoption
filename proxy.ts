import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { SESSION_COOKIE, productGate } from "@/lib/access-token"

/** Product routes stay closed unless the visitor has a session. Local dev stays open. */
export function proxy(request: NextRequest) {
  const gate = productGate(request.nextUrl.pathname, request.cookies.get(SESSION_COOKIE)?.value, process.env.NODE_ENV ?? "production")
  if (!gate) return NextResponse.next()
  const url = request.nextUrl.clone()
  url.pathname = gate
  url.search = ""
  return NextResponse.redirect(url)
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
  ],
}

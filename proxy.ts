import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { demoPathLocked } from "@/lib/demo-lock"

const NOT_HERE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>HarrierStone</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #fff; color: #0a0a0a; font-family: Georgia, "Times New Roman", serif; }
  main { width: min(36rem, calc(100% - 3rem)); }
  h1 { font-weight: 500; font-size: 2.4rem; letter-spacing: -0.03em; }
  a { color: inherit; }
</style>
</head>
<body>
<main>
  <h1>That page is not here</h1>
  <p><a href="/">HarrierStone</a></p>
</main>
</body>
</html>`

/** Temporary. Keeps the product demo off every server except local dev. */
export function proxy(request: NextRequest) {
  if (!demoPathLocked(request.nextUrl.pathname)) return NextResponse.next()
  return new NextResponse(NOT_HERE, {
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex",
    },
  })
}

export const config = {
  matcher: [
    "/studies",
    "/studies/:path*",
    "/rollouts",
    "/rollouts/:path*",
    "/baseline",
    "/baseline/:path*",
    "/settings",
    "/settings/:path*",
    "/notice",
    "/notice/:path*",
    "/samples",
    "/samples/:path*",
  ],
}

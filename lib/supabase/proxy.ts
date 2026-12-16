import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { authConfigured, supabasePublishableKey, supabaseUrl } from "./env"

/** Refreshes the Supabase session cookies on every request and returns the signed-in user ID, if any. */
export async function refreshSession(request: NextRequest): Promise<{ response: NextResponse; userId: string | null }> {
  let response = NextResponse.next({ request })
  if (!authConfigured()) return { response, userId: null }
  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
      },
    },
  })
  const { data } = await supabase.auth.getClaims()
  const sub = data?.claims?.sub
  return { response, userId: typeof sub === "string" ? sub : null }
}

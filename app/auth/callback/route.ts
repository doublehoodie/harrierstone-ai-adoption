import { NextResponse, type NextRequest } from "next/server"
import { database } from "@/lib/db"
import { recordSignIn, runAs } from "@/lib/repo"
import { safeNext } from "@/lib/session"
import { authClient } from "@/lib/supabase/server"

/** Where sign-in links and Google sign-in land. Swaps the one-time code for a session, records the sign-in, and moves on. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const next = safeNext(request.nextUrl.searchParams.get("next"))
  const back = new URL("/signin", request.nextUrl.origin)
  back.searchParams.set("next", next)
  if (!code) {
    back.searchParams.set("error", request.nextUrl.searchParams.get("error_code") === "signup_disabled" ? "not-invited" : "link")
    return NextResponse.redirect(back)
  }
  const supabase = await authClient()
  const { data, error } = await supabase.auth.exchangeCodeForSession(code)
  if (error || !data.user) {
    back.searchParams.set("error", "link")
    return NextResponse.redirect(back)
  }
  try {
    await runAs(database(), { userId: data.user.id }, (tx) => recordSignIn(tx, data.user.app_metadata?.provider ?? "email"))
  } catch (failure) {
    console.error("Sign-in not recorded", failure)
  }
  return NextResponse.redirect(new URL(next, request.nextUrl.origin))
}

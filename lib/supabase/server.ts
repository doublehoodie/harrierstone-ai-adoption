import "server-only"
import { createServerClient } from "@supabase/ssr"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { supabasePublishableKey, supabaseUrl } from "./env"

/** Supabase Auth for this request, with the session in cookies. Server Components cannot set cookies, so writes there are skipped; the proxy refreshes them. */
export async function authClient(): Promise<SupabaseClient> {
  const jar = await cookies()
  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) jar.set(name, value, options)
        } catch {
          // Called from a Server Component. The proxy keeps the session fresh instead.
        }
      },
    },
  })
}

/**
 * Supabase Auth with the secret key: creates accounts for invited people. Server only, never per user.
 * Data reads and writes never use this; they go through row-level security.
 */
export function authAdmin(): SupabaseClient {
  const key = process.env.SUPABASE_SECRET_KEY?.trim()
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set. Add the secret key from Supabase → Project Settings → API Keys.")
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } })
}

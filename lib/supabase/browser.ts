import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { supabasePublishableKey, supabaseUrl } from "./env"

let client: SupabaseClient | null = null

/** Supabase in the browser, with the publishable key. Used only to send a file to a one-time upload address the server made. */
export function browserSupabase(): SupabaseClient {
  client ??= createClient(supabaseUrl(), supabasePublishableKey(), { auth: { persistSession: false, autoRefreshToken: false } })
  return client
}

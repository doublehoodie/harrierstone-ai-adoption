/** Supabase Auth settings. The publishable key is safe in the browser; the secret key never leaves the server. */
export function supabaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set. Add the project URL from Supabase → Project Settings → API.")
  return value
}

export function supabasePublishableKey(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Add the publishable key from Supabase → Project Settings → API Keys.")
  return value
}

export function authConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim())
}

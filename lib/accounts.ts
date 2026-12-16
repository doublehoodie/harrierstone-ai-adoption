import "server-only"
import { authAdmin } from "./supabase/server"

/**
 * Makes sure an invited person has a Supabase Auth account, so an email link or Google sign-in works for them.
 * Sign-ups stay off in Supabase: this is the only way accounts are made. An account alone opens nothing;
 * access comes from accepting the invitation.
 */
export async function ensureAccount(email: string): Promise<{ ok: true } | { ok: false; error: string }> {
  let admin
  try {
    admin = authAdmin()
  } catch {
    return { ok: false, error: "Accounts can't be created yet: SUPABASE_SECRET_KEY is not set." }
  }
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (!error || error.code === "email_exists" || error.status === 422) return { ok: true }
  console.error("Account not created", error)
  return { ok: false, error: "The account could not be created. Try again." }
}

import bcrypt from "bcryptjs"

/** True when the email is listed in OWNER_EMAILS and the password matches OWNER_PASSWORD_HASH. */
export async function checkFounder(email: string, password: string): Promise<boolean> {
  const allowed = (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  const hash = process.env.OWNER_PASSWORD_HASH ?? ""
  if (!hash || !password) return false
  let match = false
  try {
    match = await bcrypt.compare(password, hash)
  } catch {
    return false
  }
  return match && allowed.includes(email.trim().toLowerCase())
}

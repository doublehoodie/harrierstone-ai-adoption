/** Sign-in buttons shown besides email. Each is turned on in Supabase first, then here. */
export function signInProviders(): { google: boolean; microsoft: boolean } {
  return { google: process.env.AUTH_GOOGLE === "on", microsoft: process.env.AUTH_MICROSOFT === "on" }
}

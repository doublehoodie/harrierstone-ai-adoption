/**
 * Database admin tasks, run by hand against the database in DIRECT_DATABASE_URL (Supabase's session pooler).
 *
 *   npm run db:migrate                      apply migrations in db/migrations, and make the private uploads bucket
 *   npm run db:seed                         rebuild the read-only Sample company
 *   npm run db:company -- --name "Acme" --owner-email a@acme.com
 *                                           create a company owned by that person (their account is made if needed)
 *   npm run db:owner -- --email you@example.com [--from <user id>]
 *                                           hand every company of the Stage 1 stand-in owner (FOUNDER_USER_ID, or --from)
 *                                           to that person's real account, made if needed. Run once per database.
 *
 * company and owner also need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY, to make sign-in accounts.
 *
 * These connect as the database owner, so row-level security does not apply. Never call them from the app.
 */
import { createClient } from "@supabase/supabase-js"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { buildDemoWorkspace } from "../lib/always-on-demo"
import { SAMPLE_COMPANY_NAME, createCompany, memberCompanies, moveMemberships, runAs, seedSample, type Db } from "../lib/repo"
import { buildAppDemos } from "../lib/synthetic"
import { defaultWorkspace } from "../lib/workspace"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function connect() {
  const url = process.env.DIRECT_DATABASE_URL
  if (!url) throw new Error("DIRECT_DATABASE_URL is not set. Add the Supabase session pooler URL to .env.local.")
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  return { client, db: drizzle(client) as unknown as Db }
}

/** The person's sign-in account: found by email, or made with the email already confirmed. Sign-ups stay off. */
async function accountFor(email: string): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in the env file to make accounts.")
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const created = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (created.data.user) {
    console.log(`Made a sign-in account for ${email}.`)
    return created.data.user.id
  }
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw new Error(`Could not list accounts: ${error.message}`)
    const found = data.users.find((user) => user.email?.toLowerCase() === email)
    if (found) return found.id
    if (data.users.length < 200) break
  }
  throw new Error(`Could not make or find an account for ${email}: ${created.error?.message ?? "unknown error"}`)
}

/** The private Storage bucket for uploaded files (Stage 3). Made once; later runs leave it as it is. */
async function ensureUploadBucket(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  if (!url || !key) {
    console.log("Uploads bucket not checked: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in the env file.")
    return
  }
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const found = await admin.storage.getBucket("uploads")
  if (found.data) {
    if (found.data.public) throw new Error("The uploads bucket is public. Make it private in Supabase Storage before going on.")
    console.log("Uploads bucket is in place and private.")
    return
  }
  const made = await admin.storage.createBucket("uploads", { public: false, fileSizeLimit: 20 * 1024 * 1024 })
  if (made.error) throw new Error(`Could not make the uploads bucket: ${made.error.message}`)
  console.log("Made the private uploads bucket.")
}

function email(name: string): string {
  const value = arg(name)?.trim().toLowerCase() ?? ""
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error(`--${name} must be an email address.`)
  return value
}

function arg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? null) : null
}

async function main() {
  const task = process.argv[2]
  const { client, db } = connect()
  try {
    if (task === "migrate") {
      await migrate(drizzle(client), { migrationsFolder: "db/migrations" })
      console.log("Migrations applied.")
      await ensureUploadBucket()
    } else if (task === "seed") {
      const studies = buildAppDemos()
      const workspace = buildDemoWorkspace({ company: SAMPLE_COMPANY_NAME }, studies)
      await seedSample(db, studies, workspace, SAMPLE_COMPANY_NAME)
      console.log(`Sample company rebuilt: ${studies.length} studies, ${workspace.investments.length} tools.`)
    } else if (task === "company") {
      const name = arg("name")?.trim()
      if (!name) throw new Error('Name the company: npm run db:company -- --name "Acme" --owner-email a@acme.com')
      const owner = await accountFor(email("owner-email"))
      const id = await createCompany(db, { name, ownerUserId: owner, workspace: { ...defaultWorkspace(), company: name } })
      console.log(`Created ${name} (${id}). Its owner can sign in now.`)
    } else if (task === "staff") {
      // A HarrierStone staff account: sign-in only, no company. /admin opens once the address is in PLATFORM_ADMIN_EMAILS.
      const address = email("email")
      await accountFor(address)
      const listed = (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase())
      console.log(
        listed.includes(address)
          ? `${address} can sign in, and is a platform admin in this env file.`
          : `${address} can sign in. Add it to PLATFORM_ADMIN_EMAILS in Vercel to open the admin page.`,
      )
    } else if (task === "owner") {
      const to = await accountFor(email("email"))
      const from = (arg("from") ?? process.env.FOUNDER_USER_ID ?? "").trim()
      if (!UUID.test(from)) throw new Error("Give the stand-in owner's user ID with --from, or keep FOUNDER_USER_ID in the env file for this run.")
      if (from === to) throw new Error("That account already owns those companies.")
      const companies = await runAs(db, { userId: from }, (tx) => memberCompanies(tx))
      const moved = await moveMemberships(db, from, to)
      console.log(moved > 0 ? `Moved ${companies.map((item) => item.name).join(", ")} to the new account.` : "Nothing to move: the stand-in owner has no companies (already moved?).")
    } else {
      throw new Error("Usage: tsx scripts/db.ts migrate | seed | company --name <name> --owner-email <email> | staff --email <email> | owner --email <email>")
    }
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})

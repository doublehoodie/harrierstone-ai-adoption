/**
 * Database admin tasks, run by hand against the database in DIRECT_DATABASE_URL (Supabase's session pooler).
 *
 *   npm run db:migrate                      apply migrations in db/migrations
 *   npm run db:seed                         rebuild the read-only Sample company
 *   npm run db:company -- --name "Acme"     create a company and its first owner
 *
 * These connect as the database owner, so row-level security does not apply. Never call them from the app.
 */
import { randomUUID } from "node:crypto"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { buildDemoWorkspace } from "../lib/always-on-demo"
import { SAMPLE_COMPANY_NAME, createCompany, memberCompanies, runAs, seedSample, type Db } from "../lib/repo"
import { buildAppDemos } from "../lib/synthetic"
import { defaultWorkspace } from "../lib/workspace"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function connect() {
  const url = process.env.DIRECT_DATABASE_URL
  if (!url) throw new Error("DIRECT_DATABASE_URL is not set. Add the Supabase session pooler URL to .env.local.")
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  return { client, db: drizzle(client) as unknown as Db }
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
    } else if (task === "seed") {
      const studies = buildAppDemos()
      const workspace = buildDemoWorkspace({ company: SAMPLE_COMPANY_NAME }, studies)
      await seedSample(db, studies, workspace, SAMPLE_COMPANY_NAME)
      console.log(`Sample company rebuilt: ${studies.length} studies, ${workspace.investments.length} tools.`)
    } else if (task === "company") {
      const name = arg("name")?.trim()
      if (!name) throw new Error('Name the company: npm run db:company -- --name "Acme"')
      const existing = process.env.FOUNDER_USER_ID?.trim()
      const owner = arg("owner")?.trim() || (existing && UUID.test(existing) ? existing : randomUUID())
      if (!UUID.test(owner)) throw new Error("--owner must be a UUID.")
      const mine = await runAs(db, { userId: owner }, (tx) => memberCompanies(tx))
      if (mine.length > 0) {
        console.log(`That owner already belongs to ${mine.map((item) => item.name).join(", ")}. Nothing created.`)
      } else {
        const id = await createCompany(db, { name, ownerUserId: owner, workspace: { ...defaultWorkspace(), company: name } })
        console.log(`Created ${name} (${id}).`)
      }
      console.log(`FOUNDER_USER_ID=${owner}`)
    } else {
      throw new Error("Usage: tsx scripts/db.ts migrate | seed | company --name <name>")
    }
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})

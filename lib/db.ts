import "server-only"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import type { Db } from "./repo"

/**
 * The app's connection: Supabase's transaction pooler (DATABASE_URL). Prepared statements are off
 * because the transaction pooler does not keep them between transactions. One client per server
 * process, kept across hot reloads in development.
 */
const globalForDb = globalThis as unknown as { harrierDb?: Db }

export function database(): Db {
  if (globalForDb.harrierDb) return globalForDb.harrierDb
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL is not set. Add the Supabase transaction pooler URL to .env.local.")
  const client = postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 15 })
  globalForDb.harrierDb = drizzle(client) as unknown as Db
  return globalForDb.harrierDb
}

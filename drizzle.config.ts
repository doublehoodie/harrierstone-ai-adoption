import { defineConfig } from "drizzle-kit"

// Migrations run on the session pooler (DIRECT_DATABASE_URL), never the transaction pooler the app uses.
export default defineConfig({
  dialect: "postgresql",
  schema: "./db/schema.ts",
  out: "./db/migrations",
  dbCredentials: { url: process.env.DIRECT_DATABASE_URL ?? "" },
  // Supabase already has anon, authenticated and service_role. Do not create or drop them.
  entities: { roles: { provider: "supabase" } },
})

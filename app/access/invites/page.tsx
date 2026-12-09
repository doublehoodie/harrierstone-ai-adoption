import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { InviteForm } from "@/components/invite-form"
import { currentSession } from "@/lib/session"

export const metadata: Metadata = {
  title: "Invites",
  robots: { index: false, follow: false },
}

export default async function InvitesPage() {
  const session = await currentSession()
  if (session?.role !== "founder") redirect("/access")
  return (
    <div className="shell py-16">
      <div className="market-inner narrow">
        <p className="kicker">Private</p>
        <h1 className="page-title">Invite a guest</h1>
        <p className="lede">The link carries the name and the expiry. It is not stored.</p>
        <div className="mt-8">
          <InviteForm />
        </div>
      </div>
    </div>
  )
}

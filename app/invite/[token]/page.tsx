import type { Metadata } from "next"
import Link from "next/link"
import { signOut } from "@/app/auth/actions"
import { AcceptInvite } from "@/components/accept-invite"
import { SignInForm } from "@/components/sign-in-form"
import { signInProviders } from "@/lib/auth-providers"
import { database } from "@/lib/db"
import { hashInviteToken } from "@/lib/invite-token"
import { ROLE_LABEL } from "@/lib/permissions"
import { invitationPreview, runAs } from "@/lib/repo"
import { currentViewer } from "@/lib/session"

export const metadata: Metadata = { title: "Invitation", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const CLOSED: Record<string, string> = {
  accepted: "This invitation has already been used. Sign in to open your company.",
  expired: "This invitation has expired. Ask whoever invited you to send a new one.",
  revoked: "This invitation was cancelled. Ask whoever invited you if you still need access.",
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const preview = token.length >= 32 ? await runAs(database(), { userId: null }, (tx) => invitationPreview(tx, hashInviteToken(token))) : null
  const viewer = await currentViewer()
  const here = `/invite/${token}`

  let body: React.ReactNode
  if (!preview) {
    body = <p className="lede">This invitation link isn't valid. Check you copied the whole link, or ask for a new one.</p>
  } else if (preview.state !== "open") {
    body = (
      <>
        <p className="lede">{CLOSED[preview.state]}</p>
        <p>
          <Link className="btn" href="/signin">
            Sign in
          </Link>
        </p>
      </>
    )
  } else {
    const role = ROLE_LABEL[preview.role]
    const intro = (
      <p className="lede">
        You're invited to join <strong>{preview.companyName}</strong> as {role === "Owner" ? "an" : "a"} {role.toLowerCase()}.
      </p>
    )
    if (viewer?.kind === "member" && viewer.email === preview.email) {
      body = (
        <>
          {intro}
          <AcceptInvite token={token} label={`Join ${preview.companyName}`} />
        </>
      )
    } else if (viewer?.kind === "member") {
      body = (
        <>
          {intro}
          <p className="text-sm">
            You're signed in as <strong>{viewer.email}</strong>, but this invitation is for <strong>{preview.email}</strong>. Sign out, then open this link again and sign in with that address.
          </p>
          <form action={signOut}>
            <button className="btn btn-ghost" type="submit">
              Sign out
            </button>
          </form>
        </>
      )
    } else {
      body = (
        <>
          {intro}
          <p className="text-sm">Sign in with <strong>{preview.email}</strong> to accept.</p>
          <div className="mt-8">
            <SignInForm next={here} email={preview.email} providers={signInProviders()} />
          </div>
        </>
      )
    }
  }

  return (
    <div className="shell py-16">
      <div className="market-inner narrow stack">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <h1 className="page-title">Invitation</h1>
        {body}
      </div>
    </div>
  )
}

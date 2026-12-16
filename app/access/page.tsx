import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RedeemInvite } from "@/components/redeem-invite"

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
}

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ invite?: string; expired?: string }> }) {
  const { invite, expired } = await searchParams
  if (!invite && !expired) redirect("/signin")
  return (
    <div className="shell py-16">
      <div className="market-inner narrow">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <p className="kicker">Private</p>
        {invite ? (
          <>
            <h1 className="page-title">Your visit</h1>
            <RedeemInvite token={invite} />
          </>
        ) : expired ? (
          <>
            <h1 className="page-title">This link has expired</h1>
            <p className="lede">Ask for a new link, or book a walkthrough.</p>
            <p className="mt-8">
              <Link href="/contact" className="btn">
                Book a demo
              </Link>
            </p>
          </>
        ) : null}
      </div>
    </div>
  )
}

import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { SignInForm } from "@/components/sign-in-form"
import { signInProviders } from "@/lib/auth-providers"
import { currentViewer, safeNext } from "@/lib/session"

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } }

const ERRORS: Record<string, string> = {
  link: "That sign-in link has expired or was opened in a different browser. Ask for a new one below.",
  "not-invited": "That account hasn't been invited to HarrierStone. Ask your company's owner for an invitation.",
  provider: "That sign-in option isn't available. Use your email instead.",
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const params = await searchParams
  const next = safeNext(params.next)
  const viewer = await currentViewer()
  if (viewer?.kind === "member") redirect(next)
  return (
    <div className="shell py-16">
      <div className="market-inner narrow stack">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <h1 className="page-title">Sign in</h1>
        <p className="lede">HarrierStone accounts are by invitation. Use the email your invitation was sent to.</p>
        {params.error && ERRORS[params.error] && <p className="form-error">{ERRORS[params.error]}</p>}
        <div className="mt-8">
          <SignInForm next={next} providers={signInProviders()} />
        </div>
      </div>
    </div>
  )
}

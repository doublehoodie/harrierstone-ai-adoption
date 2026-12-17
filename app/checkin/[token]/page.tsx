import type { Metadata } from "next"
import Link from "next/link"
import { CheckInForm, StopCheckIns } from "@/components/checkin-form"
import { replyView } from "@/lib/checkin-store"
import { database } from "@/lib/db"

export const metadata: Metadata = { title: "Check-in", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** A check-in link: no account needed. The link works once and only until the check-in closes. */
export default async function CheckInPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ stop?: string }> }) {
  const { token } = await params
  const { stop } = await searchParams
  const view = await replyView(database(), token)
  return (
    <div className="shell py-16">
      <div className="market-inner narrow stack">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <h1 className="page-title">{view.company ? `Check-in for ${view.company}` : "Check-in"}</h1>
        {view.state === "unknown" ? (
          <p className="lede">This link isn&apos;t valid. Use the link in your most recent check-in email.</p>
        ) : stop ? (
          view.stopped ? (
            <p className="lede">You won&apos;t get more check-in emails for this study from {view.company}.</p>
          ) : (
            <StopCheckIns token={token} company={view.company} />
          )
        ) : view.state === "answered" ? (
          <p className="lede">You already answered this check-in. Thank you.</p>
        ) : view.state === "closed" ? (
          <p className="lede">This check-in has closed. Thank you for your time.</p>
        ) : (
          <>
            <p>
              {view.company} is learning how a new tool affects everyday work. Your answers are combined with your group&apos;s. Nobody at {view.company} sees who
              answered or what any one person said, and a group&apos;s results stay hidden until at least {view.floor} people have answered. Answering is voluntary.
            </p>
            <p className="text-sm text-muted">Open until {view.closesOn}.</p>
            <CheckInForm token={token} tool={view.tool} questions={view.questions} />
            <p className="text-sm text-muted">
              <Link href={`/checkin/${encodeURIComponent(token)}?stop=1`}>Stop check-in emails</Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}

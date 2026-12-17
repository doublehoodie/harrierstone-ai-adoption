import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { CheckInForm } from "@/components/checkin-form"
import { CHECKIN_QUESTIONS } from "@/lib/checkin"
import { getStudy } from "@/lib/store"

export const metadata: Metadata = { title: "Check-in preview", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** What people on the list see, for members of the study's company. The longest version: the group with the tool, after go-live. Nothing is saved. */
export default async function CheckInPreviewPage({ params }: { params: Promise<{ studyId: string }> }) {
  const { studyId } = await params
  const study = await getStudy(studyId)
  if (!study) notFound()
  return (
    <div className="shell py-16">
      <div className="market-inner narrow stack">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <p className="kicker">Preview. Nothing you enter is saved.</p>
        <h1 className="page-title">Check-in for {study.company}</h1>
        <p>
          {study.company} is learning how a new tool affects everyday work. Your answers are combined with your group&apos;s. Nobody at {study.company} sees who answered or
          what any one person said, and a group&apos;s results stay hidden until at least {study.privacyFloor} people have answered. Answering is voluntary.
        </p>
        <p className="text-sm text-muted">
          This shows all 8 questions. The group that waits, and everyone at the baseline, get questions 1 to 4.
        </p>
        <CheckInForm token="preview" tool={study.tool} questions={[...CHECKIN_QUESTIONS]} preview />
      </div>
    </div>
  )
}

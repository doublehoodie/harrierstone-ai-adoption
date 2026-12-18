"use client"

import Link from "next/link"
import { receiveNextDay } from "@/app/actions"
import { arrivalAction, feed, nextArrival } from "@/lib/feed"
import { formatChange, formatRange, readingClass } from "@/lib/format"
import { rolloutWindow, weekCounts } from "@/lib/progress"
import type { Report } from "@/lib/analysis"
import type { Study } from "@/lib/types"
import { LimitNote } from "./limit-note"
import { Status, useRunner } from "./use-runner"

export function WarRoom({ study, report, home = false }: { study: Study; report: Report; home?: boolean }) {
  const { run, pending, error, warnings } = useRunner()
  const primary = report.primary
  const when = rolloutWindow(study)
  const items = feed(study)
  const arrival = nextArrival(study)

  return (
    <section className="war-room">
      <div className="stack">
        <p className="kicker">Live rollout</p>
        <h2>{home ? study.name : "This week"}</h2>
        {when ? <p className="text-sm text-muted">{when}</p> : null}
        <p>
          {primary?.did == null ? (
            "No reading yet."
          ) : (
            <span className={readingClass(primary, report.settled)}>
              {`${primary.name} is ${formatChange(primary.did, primary.unit)} so far${primary.ciLow != null && primary.ciHigh != null ? ` (95% range ${formatRange(primary.ciLow, primary.ciHigh, primary.unit)})` : ""}.`}
            </span>
          )}{" "}
          {primary?.did != null && <span className="pill">{report.readingLabel}</span>}
        </p>
        <LimitNote limit={report.teamLimit} />
        {home && (
          <p className="text-sm text-muted">{`${weekCounts(study).post} of ${study.design.plannedPostWeeks} weeks in`}</p>
        )}
        {study.openWeek && (
          <p className="text-sm text-muted">
            {study.openWeek.day < 2
              ? `Check-in not sent yet to the ${study.openWeek.invited} people who get it first.`
              : `Check-in: ${study.openWeek.replies} of ${study.openWeek.invited} replies, still open.`}
          </p>
        )}
        {study.pausedAt && <p className="text-sm text-muted">Collection paused</p>}
        {arrival && !study.pausedAt && (
          <div className="row">
            <button type="button" className="btn" disabled={pending} onClick={() => run(() => receiveNextDay(study.id))}>
              {pending ? "Adding" : arrivalAction(arrival)}
            </button>
            {home && (
              <Link href={`/studies/${study.id}`} className="btn btn-ghost">
                Open the rollout
              </Link>
            )}
          </div>
        )}
        {home && (study.pausedAt || !arrival) && (
          <Link href={`/studies/${study.id}`} className="btn btn-ghost">
            Open the rollout
          </Link>
        )}
        <Status error={error} warnings={warnings} />
      </div>
      <ol className="feed">
        {items.map((item) => (
          <li key={`${item.at}:${item.text}`}>
            <span className="feed-when">{item.when}</span>
            <span>{item.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

import Link from "next/link"
import { Icon } from "@/components/icon"
import { shortDate } from "@/lib/dates"
import { formatMoney } from "@/lib/format"
import { cancelBy } from "@/lib/renewals"
import { statusLabel, studyStatus } from "@/lib/status"
import type { Study } from "@/lib/types"
import type { PortfolioInvestment } from "@/lib/workspace"

export function RenewalEventPanel({
  investment,
  renewalDate,
  studies,
  closeHref,
  editHref,
  canStartStudy,
}: {
  investment: PortfolioInvestment
  renewalDate: string
  studies: Study[]
  closeHref: string
  editHref: string | null
  canStartStudy: boolean
}) {
  const cancel = cancelBy(renewalDate, investment.noticeDays)
  const cost = investment.billing.period === "once" ? `${formatMoney(investment.costAnnual)} once` : `${formatMoney(investment.costAnnual)} a year`
  return (
    <aside className="renewal-pop" role="dialog" aria-labelledby="renewal-pop-title">
      <div className="row justify-between">
        <p className="kicker">{investment.vendor}</p>
        <Link className="btn btn-ghost btn-icon" href={closeHref} aria-label="Close" title="Close">
          <Icon name="close" size={16} />
        </Link>
      </div>
      <h2 id="renewal-pop-title" className="font-semibold">
        {investment.tool}
      </h2>
      <p className="text-sm">Renewal {shortDate(renewalDate)}</p>
      <p className="text-sm">{cost}</p>
      {cancel && <p className="text-sm text-muted">Cancel by {shortDate(cancel)}</p>}
      {studies.length > 0 ? (
        <p className="text-sm">
          {studies.map((study) => (
            <Link key={study.id} className="underline" href={`/studies/${study.id}`}>
              {study.name}
              <span className="text-muted"> {statusLabel(studyStatus(study))}</span>
            </Link>
          ))}
        </p>
      ) : (
        <p className="text-sm text-muted">No study yet.</p>
      )}
      <div className="row">
        {studies.length === 0 && canStartStudy ? (
          <Link className="btn" href={`/studies/new?investment=${investment.id}`}>
            Start a study
          </Link>
        ) : (
          <Link className="btn" href={`/baseline?investment=${investment.id}`}>
            Open baseline
          </Link>
        )}
        {editHref && (
          <Link className="btn btn-ghost" href={editHref}>
            Edit tool
          </Link>
        )}
        {studies.length === 0 && canStartStudy && (
          <Link className="btn btn-ghost" href={`/baseline?investment=${investment.id}`}>
            Open baseline
          </Link>
        )}
      </div>
    </aside>
  )
}

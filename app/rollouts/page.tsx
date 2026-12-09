import Link from "next/link"
import { ResetDemos } from "@/components/client"
import { Icon } from "@/components/icon"
import { PortfolioFilters } from "@/components/portfolio-filters"
import { RenewalRail } from "@/components/renewal-rail"
import {
  daysUntil,
  investmentStudyStatus,
  investmentUse,
  matchingStreamsForTeams,
  renewalDueSoon,
  USE_WINDOW_WEEKS,
  type InvestmentStudyStatus,
} from "@/lib/always-on"
import { shortDate, todayISO } from "@/lib/dates"
import { formatMoney, formatPct } from "@/lib/format"
import { getStudy, getWorkspace, listStudies } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import { investmentTeamIds, type PortfolioInvestment, type Workspace } from "@/lib/workspace"

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; investment?: string }>
}) {
  const { filter: rawFilter, investment: requested } = await searchParams
  const filter = parseFilter(rawFilter)
  const workspace = getWorkspace()
  const studies = listStudies()
  const studyById = new Map(studies.map((study) => [study.id, study]))

  const rows = workspace.investments
    .map((investment) => {
      const study = investment.studyId ? studyById.get(investment.studyId) ?? getStudy(investment.studyId) : null
      const status = investmentStudyStatus(investment, study)
      return { investment, study, status }
    })
    .filter((row) => filter === "all" || row.status === filter)

  const selected =
    rows.find((row) => row.investment.id === requested) ??
    rows.find((row) => renewalDueSoon(row.investment, workspace.renewalLeadDays)) ??
    rows[0]

  const timeline = [...workspace.investments].sort((a, b) => a.renewalDate.localeCompare(b.renewalDate))
  const today = todayISO()

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Portfolio</h1>
          </div>
          <div className="row">
            <Link href="/baseline" className="btn btn-ghost btn-icon" aria-label="Baseline streams" title="Baseline streams">
              <Icon name="status" size={16} />
            </Link>
            <Link href="/studies/new" className="btn btn-icon" aria-label="New study" title="New study">
              <Icon name="plus" size={16} />
            </Link>
          </div>
        </div>

        {timeline.length > 0 && (
          <section className="renewal-calendar" aria-label="Renewal calendar">
            <p className="kicker">Renewal calendar</p>
            <RenewalRail
              tiles={timeline.map((investment) => {
                const days = daysUntil(today, investment.renewalDate)
                return {
                  id: investment.id,
                  href: `/baseline?investment=${investment.id}`,
                  when: shortDate(investment.renewalDate),
                  tool: investment.tool,
                  meta: days < 0 ? `${Math.abs(days)} days past` : days === 0 ? "Today" : `${days} days`,
                }
              })}
            />
          </section>
        )}

        <div className="study-shell">
          <nav className="study-nav" aria-label="AI investments">
            <PortfolioFilters filter={filter} />
            {rows.map(({ investment, status }) => {
              const active = investment.id === selected?.investment.id
              return (
                <Link
                  key={investment.id}
                  href={`/rollouts?investment=${investment.id}${filter === "all" ? "" : `&filter=${filter}`}`}
                  className={active ? "study-pick portfolio-pick active" : "study-pick portfolio-pick"}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="status">
                    <span className={`status-dot ${statusTone(status)}`} />
                    {statusLabel(status)}
                  </span>
                  <span className="study-pick-name">{investment.tool}</span>
                  <span className="study-pick-meta">
                    {investment.vendor} · {FUNCTION_LABEL[investment.functionId]} · renews {shortDate(investment.renewalDate)}
                  </span>
                  {renewalDueSoon(investment, workspace.renewalLeadDays) && (
                    <span className="study-pick-chain">Renewal within {workspace.renewalLeadDays} days</span>
                  )}
                </Link>
              )
            })}
            <div className="mt-4">
              <ResetDemos />
            </div>
          </nav>

          <div className="study-content stack">
            {selected ? (
              <InvestmentDetail
                workspace={workspace}
                investment={selected.investment}
                status={selected.status}
                studyName={selected.study?.name ?? null}
              />
            ) : (
              <p className="text-sm text-muted">No investments match this filter.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function InvestmentDetail({
  workspace,
  investment,
  status,
  studyName,
}: {
  workspace: Workspace
  investment: PortfolioInvestment
  status: InvestmentStudyStatus
  studyName: string | null
}) {
  const leadDays = workspace.renewalLeadDays
  const streams = matchingStreamsForTeams(workspace, investmentTeamIds(investment))
  const names = (ids: string[]) =>
    ids.map((id) => workspace.teams.find((team) => team.id === id)?.name ?? id).join(", ") || "none"
  const use = investmentUse(workspace, investment)
  const startHref = `/studies/new?investment=${investment.id}`
  const training = investment.kind === "training"

  return (
    <section className="card stack">
      <p className="kicker">{investment.vendor}</p>
      <h2 className="screen-title">{investment.tool}</h2>
      <p className="text-sm text-muted">{investment.name}</p>
      <div className="grid-2">
        <Fact label={training ? "Trained" : "Seats"} value={seatsLine(investment, use)} />
        <Fact label="Annual cost" value={formatMoney(investment.costAnnual)} />
        <Fact label="Spend YTD" value={formatMoney(investment.spendYtd)} />
        <Fact
          label={training ? "Completed vs bar" : "Use vs bar"}
          value={use.share == null ? "Not on file" : `${formatPct(use.share)} (bar ${formatPct(investment.useThreshold)})`}
        />
        <Fact label="Owner" value={investment.owner} />
        <Fact label="Live since" value={shortDate(investment.goLiveDate)} />
        <Fact label="Renewal" value={shortDate(investment.renewalDate)} />
      </div>
      <p className="text-sm">
        {training ? `Trained: ${names(investment.rolloutTeamIds)}.` : `First: ${names(investment.rolloutTeamIds)} · waits: ${names(investment.waitingTeamIds)}.`}{" "}
        Use is the headcount-weighted average of the last {USE_WINDOW_WEEKS} weeks on the baseline stream. Use and spend are context only — they do not decide keep, expand, or cut.
      </p>
      <p className="text-sm">
        Study status: <strong>{statusLabel(status)}</strong>
        {studyName ? ` · ${studyName}` : ""}.
        {streams.length > 0 ? (
          <>
            {" "}
            Baseline stream:{" "}
            <Link className="underline" href={`/baseline?investment=${investment.id}`}>
              {streams.map((item) => item.name).join(", ")}
            </Link>
            .
          </>
        ) : (
          " No matching always-on baseline for these teams yet."
        )}
      </p>
      {renewalDueSoon(investment, leadDays) && (
        <div className="callout">
          <p className="callout-title">Renewal within {leadDays} days</p>
          {investment.studyId ? (
            <p>Read the study before the contract turns over.</p>
          ) : (
            <>
              <p>Start a study now so the decision is on file before the contract turns over.</p>
              <div className="row mt-2">
                <Link className="btn" href={startHref}>
                  Start a study
                </Link>
              </div>
            </>
          )}
        </div>
      )}
      <div className="row">
        {investment.studyId ? (
          <Link className="btn btn-ghost" href={`/studies/${investment.studyId}`}>
            Open study
          </Link>
        ) : (
          !renewalDueSoon(investment, leadDays) && (
            <Link className="btn" href={startHref}>
              Start a study
            </Link>
          )
        )}
      </div>
    </section>
  )
}

function seatsLine(investment: PortfolioInvestment, use: ReturnType<typeof investmentUse>): string {
  if (investment.kind === "agent") return "Agent · no seats"
  const total = investment.seats || use.people
  if (use.used == null) return String(total)
  return investment.kind === "training" ? `${total} · ${use.used} completed` : `${total} · ${use.used} used`
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="kicker">{label}</p>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  )
}

function parseFilter(value: string | undefined): "all" | InvestmentStudyStatus {
  if (value === "never" || value === "live" || value === "ended") return value
  return "all"
}

function statusLabel(status: InvestmentStudyStatus): string {
  if (status === "never") return "Never studied"
  if (status === "live") return "Study live"
  return "Ended"
}

function statusTone(status: InvestmentStudyStatus): "good" | "warn" | "neutral" {
  if (status === "ended") return "good"
  if (status === "live") return "warn"
  return "neutral"
}

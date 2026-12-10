import Link from "next/link"
import { ResetDemos } from "@/components/client"
import { Icon } from "@/components/icon"
import { InfoButton } from "@/components/info-button"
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
import { statusLabel as studyStatusLabel, studyStatus } from "@/lib/status"
import { formatMoney, formatPct } from "@/lib/format"
import { getStudy, getWorkspace, listStudies } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { Study } from "@/lib/types"
import { investmentTeamIds, type PortfolioInvestment, type Workspace } from "@/lib/workspace"

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; investment?: string }>
}) {
  const { filter: rawFilter, investment: requested } = await searchParams
  const filter = parseFilter(rawFilter)
  const workspace = await getWorkspace()
  const studies = await listStudies()
  const studyById = new Map(studies.map((study) => [study.id, study]))

  const listed = []
  for (const investment of workspace.investments) {
    const study = investment.studyId ? studyById.get(investment.studyId) ?? (await getStudy(investment.studyId)) : null
    const linked = studies
      .filter((item) => item.portfolioInvestmentId === investment.id || item.id === investment.studyId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const status = investmentStudyStatus(investment, study)
    listed.push({ investment, study, status, linked })
  }
  const rows = listed.filter((row) => filter === "all" || row.status === filter)

  const selected =
    rows.find((row) => row.investment.id === requested) ??
    rows.find((row) => renewalDueSoon(row.investment, workspace.renewalLeadDays)) ??
    rows[0]

  const timeline = [...workspace.investments].sort((a, b) => a.renewalDate.localeCompare(b.renewalDate))
  const today = todayISO()

  return (
    <div className="portfolio-page">
      <div className="shell portfolio-page-inner">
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
                  <span className="study-pick-head">
                    <span className="study-pick-name">{investment.tool}</span>
                    <span className="pill">{FUNCTION_LABEL[investment.functionId]}</span>
                  </span>
                  <span className="study-pick-meta">{investment.vendor}</span>
                  <span className="study-pick-meta">Renews {shortDate(investment.renewalDate)}</span>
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
                linked={selected.linked}
              />
            ) : (
              <p className="text-sm text-muted">No matches</p>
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
  linked,
}: {
  workspace: Workspace
  investment: PortfolioInvestment
  status: InvestmentStudyStatus
  studyName: string | null
  linked: Study[]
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
      <div className="row justify-between">
        <div className="row">
          <p className="kicker">{investment.vendor}</p>
          <span className="pill">{KIND_LABEL[investment.kind]}</span>
        </div>
        <InfoButton
          label="How use is read"
          lines={[
            `Use: headcount-weighted average of the last ${USE_WINDOW_WEEKS} weeks on the baseline stream.`,
            "Use and spend are context. The study decides keep, expand, or cut.",
          ]}
        />
      </div>
      <h2 className="screen-title">{investment.tool}</h2>
      <p className="text-sm text-muted">{investment.name}</p>
      <div className="grid-2">
        {investment.kind === "agent" ? (
          <Fact label="Seats" value="None" />
        ) : (
          <>
            <Fact label={training ? "Enrolled" : "Seats"} value={String(investment.seats || use.people)} />
            <Fact label={training ? "Completed" : "Used"} value={use.used == null ? "Not on file" : String(use.used)} />
          </>
        )}
        <Fact label="Annual cost" value={formatMoney(investment.costAnnual)} />
        <Fact label="Spend YTD" value={formatMoney(investment.spendYtd)} />
        <Fact
          label={training ? "Completed vs bar" : "Use vs bar"}
          value={use.share == null ? "Not on file" : `${formatPct(use.share)} (bar ${formatPct(investment.useThreshold)})`}
        />
        <Fact label="Owner" value={investment.owner} />
        <Fact label="Live since" value={shortDate(investment.goLiveDate)} />
        <Fact label="Renewal" value={shortDate(investment.renewalDate)} />
        {training ? (
          <Fact label="Trained teams" value={names(investment.rolloutTeamIds)} />
        ) : (
          <>
            <Fact label="First wave" value={names(investment.rolloutTeamIds)} />
            <Fact label="Waiting" value={names(investment.waitingTeamIds)} />
          </>
        )}
        <Fact
          label={linked.length > 1 ? "Studies" : "Study"}
          value={
            linked.length > 0 ? (
              <span className="stack" style={{ gap: "0.35rem" }}>
                {linked.map((item) => (
                  <Link key={item.id} className="underline" href={`/studies/${item.id}/canvas`}>
                    {item.name}
                    <span className="text-sm font-normal text-muted"> {studyStatusLabel(studyStatus(item))}</span>
                  </Link>
                ))}
              </span>
            ) : (
              <>
                {statusLabel(status)}
                {studyName && studyName !== investment.name && (
                  <span className="block text-sm font-normal text-muted">{studyName}</span>
                )}
              </>
            )
          }
        />
        <Fact
          label="Baseline stream"
          value={
            streams.length > 0 ? (
              <Link className="underline" href={`/baseline?investment=${investment.id}`}>
                {streams.map((item) => item.name).join(", ")}
              </Link>
            ) : (
              "None yet"
            )
          }
        />
      </div>
      {renewalDueSoon(investment, leadDays) && (
        <div className="callout">
          <p className="callout-title">Renewal within {leadDays} days</p>
          {!investment.studyId && (
            <>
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

const KIND_LABEL: Record<PortfolioInvestment["kind"], string> = {
  seats: "Seats",
  agent: "Agent",
  training: "Training",
  mixed: "Mixed",
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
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

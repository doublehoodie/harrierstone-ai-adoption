import Link from "next/link"
import { Icon } from "@/components/icon"
import { PortfolioFilters } from "@/components/portfolio-filters"
import { RenewalRail } from "@/components/renewal-rail"
import { ToolForm } from "@/components/tool-form"
import {
  daysUntil,
  investmentStudyStatus,
  investmentUse,
  matchingStreamsForTeams,
  renewalDueSoon,
  type InvestmentStudyStatus,
} from "@/lib/always-on"
import { shortDate, todayInZone } from "@/lib/dates"
import { cancelBy, nextRenewal, upcomingRenewals } from "@/lib/renewals"
import { statusLabel as studyStatusLabel, studyStatus } from "@/lib/status"
import { formatMoney, formatPct } from "@/lib/format"
import { getStudy, getWorkspace, listStudies, shows } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { Study } from "@/lib/types"
import { investmentTeamIds, type PortfolioInvestment, type Workspace } from "@/lib/workspace"

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; investment?: string; add?: string; edit?: string }>
}) {
  const { filter: rawFilter, investment: requested, add, edit } = await searchParams
  const filter = parseFilter(rawFilter)
  const [workspace, studies, canStudy, canTool] = await Promise.all([getWorkspace(), listStudies(), shows("study.edit"), shows("tool.edit")])
  const today = todayInZone(workspace.timeZone)
  const studyById = new Map(studies.map((study) => [study.id, study]))
  const activeInvestments = workspace.investments.filter((investment) => !investment.archived)

  const listed = []
  for (const investment of activeInvestments) {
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
    rows.find((row) => renewalDueSoon(row.investment, workspace.renewalLeadDays, today)) ??
    rows[0]

  const timeline = upcomingRenewals(activeInvestments, today)
  const editing = edit ? activeInvestments.find((investment) => investment.id === edit) ?? null : null
  const closeHref = portfolioHref(filter, selected?.investment.id)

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
            {canStudy && (
              <Link href="/studies/new" className="btn btn-ghost">
                New study
              </Link>
            )}
          </div>
        </div>

        <section className="renewal-calendar" aria-label="Renewal calendar">
          <div className="renewal-calendar-head">
            <Link href="/renewals" className="kicker">
              Renewal calendar
            </Link>
            {canTool && (
              <Link
                href={portfolioHref(filter, selected?.investment.id, { add: "1" })}
                className="renewal-calendar-add"
                aria-label="Add tool"
                title="Add tool"
              >
                <Icon name="plus" size={14} />
              </Link>
            )}
          </div>
          {timeline.length > 0 && (
            <RenewalRail
              tiles={timeline.map(({ investment, date }) => {
                const days = daysUntil(today, date)
                return {
                  id: `${investment.id}:${date}`,
                  href: `/baseline?investment=${investment.id}`,
                  when: shortDate(date),
                  tool: investment.tool,
                  meta: days === 0 ? "Today" : `${days} days`,
                }
              })}
            />
          )}
        </section>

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
                  <span className="study-pick-meta">Renews {renewalWhen(investment, today)}</span>
                  {renewalDueSoon(investment, workspace.renewalLeadDays, today) && (
                    <span className="study-pick-chain">Renewal within {workspace.renewalLeadDays} days</span>
                  )}
                </Link>
              )
            })}
          </nav>

          <div className="study-content stack">
            {selected ? (
              <InvestmentDetail
                workspace={workspace}
                investment={selected.investment}
                status={selected.status}
                studyName={selected.study?.name ?? null}
                linked={selected.linked}
                today={today}
              />
            ) : (
              <p className="text-sm text-muted">No matches</p>
            )}
          </div>
        </div>
      </div>
      {canTool && add === "1" && <ToolForm renewalDate={today} returnTo={closeHref} closeHref={closeHref} />}
      {canTool && editing && <ToolForm investment={editing} renewalDate={editing.renewalDate} returnTo={closeHref} closeHref={closeHref} />}
    </div>
  )
}

function InvestmentDetail({
  workspace,
  investment,
  status,
  studyName,
  linked,
  today,
}: {
  workspace: Workspace
  investment: PortfolioInvestment
  status: InvestmentStudyStatus
  studyName: string | null
  linked: Study[]
  today: string
}) {
  const leadDays = workspace.renewalLeadDays
  const streams = matchingStreamsForTeams(workspace, investmentTeamIds(investment))
  const names = (ids: string[]) =>
    ids.map((id) => workspace.teams.find((team) => team.id === id)?.name ?? id).join(", ") || "none"
  const use = investmentUse(workspace, investment)
  const startHref = `/studies/new?investment=${investment.id}`
  const training = investment.kind === "training"
  const next = nextRenewal(investment, today)
  const cancel = next ? cancelBy(next, investment.noticeDays) : null

  return (
    <section className="card stack">
      <div className="row">
        <p className="kicker">{investment.vendor}</p>
        <span className="pill">{KIND_LABEL[investment.kind]}</span>
      </div>
      <h2 className="screen-title">{investment.tool}</h2>
      <p className="text-sm text-muted">{investment.name}</p>
      <div className="grid-2">
        {investment.kind === "agent" ? (
          <Fact label="Seats" value="No seats. This investment is an agent." />
        ) : (
          <>
            <Fact label={training ? "Enrolled" : "Seats"} value={String(investment.seats || use.people)} />
            <Fact label={training ? "Completed" : "Used"} value={use.used == null ? "No use recorded yet." : String(use.used)} />
          </>
        )}
        <Fact label="Annual cost" value={formatMoney(investment.costAnnual)} />
        <Fact label="Spend YTD" value={formatMoney(investment.spendYtd)} />
        <Fact
          label={training ? "Completed vs use target" : "Use vs use target"}
          value={use.share == null ? "No use recorded yet." : `${formatPct(use.share)} (use target ${formatPct(investment.useThreshold)})`}
        />
        <Fact label="Owner" value={investment.owner} />
        <Fact label="Live since" value={shortDate(investment.goLiveDate)} />
        <Fact label="Renewal" value={next ? shortDate(next) : "No renewal scheduled"} />
        {cancel && <Fact label="Cancel by" value={shortDate(cancel)} />}
        {training ? (
          <Fact label="Trained teams" value={names(investment.rolloutTeamIds)} />
        ) : (
          <>
            <Fact label="Gets it first" value={names(investment.rolloutTeamIds)} />
            <Fact label="Waits" value={names(investment.waitingTeamIds)} />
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
              "No baseline stream yet. Add one on Baseline."
            )
          }
        />
      </div>
      {renewalDueSoon(investment, leadDays, today) && (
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
      {(investment.studyId || !renewalDueSoon(investment, leadDays, today)) && (
        <div className="row">
          {investment.studyId ? (
            <Link className="btn btn-ghost" href={`/studies/${investment.studyId}`}>
              Open study
            </Link>
          ) : (
            <Link className="btn" href={startHref}>
              Start a study
            </Link>
          )}
        </div>
      )}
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

function renewalWhen(investment: PortfolioInvestment, today: string): string {
  const next = nextRenewal(investment, today)
  return next ? shortDate(next) : "No renewal scheduled"
}

function portfolioHref(filter: "all" | InvestmentStudyStatus, investment: string | undefined, extra?: Record<string, string>): string {
  const params = new URLSearchParams()
  if (investment) params.set("investment", investment)
  if (filter !== "all") params.set("filter", filter)
  if (extra) {
    for (const [name, value] of Object.entries(extra)) params.set(name, value)
  }
  const query = params.toString()
  return query ? `/rollouts?${query}` : "/rollouts"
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

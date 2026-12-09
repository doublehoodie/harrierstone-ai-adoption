import Link from "next/link"
import { ResetDemos } from "@/components/client"
import {
  investmentStudyStatus,
  matchingStreamsForTeams,
  renewalDueSoon,
  type InvestmentStudyStatus,
} from "@/lib/always-on"
import { formatMoney, formatPct } from "@/lib/format"
import { getStudy, getWorkspace, listStudies } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { PortfolioInvestment } from "@/lib/workspace"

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

  const renewing = workspace.investments.filter((item) => renewalDueSoon(item, workspace.renewalLeadDays))

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Portfolio</h1>
            <p className="screen-note">
              Every AI investment in this workspace. Use and spend are context only — a keep / expand / cut comes from a study.
            </p>
          </div>
          <div className="row">
            <Link href="/baseline" className="btn btn-ghost">
              Baseline streams
            </Link>
            <Link href="/studies/new" className="btn">
              New study
            </Link>
          </div>
        </div>

        {renewing.length > 0 && (
          <section className="card stack" style={{ marginBottom: "1rem" }}>
            <p className="kicker">Renewal calendar</p>
            <h2 className="font-semibold">Due within {workspace.renewalLeadDays} days</h2>
            <ul className="stack" style={{ gap: "0.65rem" }}>
              {renewing.map((investment) => {
                const streams = matchingStreamsForTeams(workspace, investment.teamIds)
                return (
                  <li key={investment.id} className="row justify-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                    <div>
                      <p className="font-semibold">{investment.tool}</p>
                      <p className="text-sm text-muted">
                        Renews {investment.renewalDate}
                        {streams.length > 0 ? ` · Baseline ready (${streams.map((item) => item.name).join(", ")})` : " · No matching baseline stream yet"}
                      </p>
                    </div>
                    <Link className="btn" href={`/studies/new?investment=${investment.id}`}>
                      Start a study
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <div className="study-shell">
          <nav className="study-nav" aria-label="AI investments">
            <div className="portfolio-filters" role="tablist" aria-label="Study status">
              {(
                [
                  ["all", "All"],
                  ["never", "Never studied"],
                  ["live", "Study live"],
                  ["ended", "Ended"],
                ] as const
              ).map(([id, label]) => (
                <Link
                  key={id}
                  href={id === "all" ? "/rollouts" : `/rollouts?filter=${id}`}
                  className={filter === id ? "btn" : "btn btn-ghost"}
                  aria-current={filter === id ? "page" : undefined}
                >
                  {label}
                </Link>
              ))}
            </div>
            {rows.map(({ investment, status }) => {
              const active = investment.id === selected?.investment.id
              return (
                <Link
                  key={investment.id}
                  href={`/rollouts?investment=${investment.id}${filter === "all" ? "" : `&filter=${filter}`}`}
                  className={active ? "study-pick active" : "study-pick"}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="status">
                    <span className={`status-dot ${statusTone(status)}`} />
                    {statusLabel(status)}
                  </span>
                  <span className="study-pick-name">{investment.tool}</span>
                  <span className="study-pick-meta">
                    {investment.vendor} · {FUNCTION_LABEL[investment.functionId]} · renews {investment.renewalDate}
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
                investment={selected.investment}
                status={selected.status}
                studyName={selected.study?.name ?? null}
                streams={matchingStreamsForTeams(workspace, selected.investment.teamIds)}
                leadDays={workspace.renewalLeadDays}
                teamNames={workspace.teams.filter((team) => selected.investment.teamIds.includes(team.id)).map((team) => team.name)}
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
  investment,
  status,
  studyName,
  streams,
  leadDays,
  teamNames,
}: {
  investment: PortfolioInvestment
  status: InvestmentStudyStatus
  studyName: string | null
  streams: ReturnType<typeof matchingStreamsForTeams>
  leadDays: number
  teamNames: string[]
}) {
  return (
    <section className="card stack">
      <p className="kicker">{investment.vendor}</p>
      <h2 className="screen-title">{investment.tool}</h2>
      <p className="text-sm text-muted">{investment.name}</p>
      <div className="grid-2">
        <Fact label="Seats" value={investment.seats ? String(investment.seats) : "—"} />
        <Fact label="Annual cost" value={formatMoney(investment.costAnnual)} />
        <Fact label="Spend YTD" value={formatMoney(investment.spendYtd)} />
        <Fact
          label="Use vs bar"
          value={
            investment.useShare == null
              ? "Not on file"
              : `${formatPct(investment.useShare)} (bar ${formatPct(investment.useThreshold)})`
          }
        />
        <Fact label="Owner" value={investment.owner} />
        <Fact label="Renewal" value={investment.renewalDate} />
      </div>
      <p className="text-sm">
        Teams: {teamNames.join(", ") || "None linked"}. Use and spend here are context only — they do not decide keep, expand, or cut.
      </p>
      <p className="text-sm">
        Study status: <strong>{statusLabel(status)}</strong>
        {studyName ? ` · ${studyName}` : ""}.
        {streams.length > 0
          ? ` Matching baseline stream: ${streams.map((item) => item.name).join(", ")}.`
          : " No matching always-on baseline for these teams yet."}
      </p>
      {renewalDueSoon(investment, leadDays) && (
        <div className="callout">
          <p className="callout-title">Renewal within {leadDays} days</p>
          <p>Start a study now so the decision is on file before the contract turns over.</p>
        </div>
      )}
      <div className="row">
        <Link className="btn" href={`/studies/new?investment=${investment.id}`}>
          Start a study
        </Link>
        {investment.studyId && (
          <Link className="btn btn-ghost" href={`/studies/${investment.studyId}`}>
            Open study
          </Link>
        )}
      </div>
    </section>
  )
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

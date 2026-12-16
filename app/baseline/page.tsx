import Link from "next/link"
import { StreamBoard } from "@/components/stream-board"
import { StreamInfo } from "@/components/stream-info"
import { matchingStreamsForTeams, teamUse } from "@/lib/always-on"
import { shortDate, todayInZone } from "@/lib/dates"
import { nextRenewal } from "@/lib/renewals"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL, getTemplate } from "@/lib/templates"
import { investmentTeamIds, type BaselineStream, type PortfolioInvestment, type Workspace } from "@/lib/workspace"

export default async function BaselinePage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  const workspace = await getWorkspace()
  const today = todayInZone(workspace.timeZone)
  const visible = workspace.investments.filter((item) => !item.archived)
  const focus = visible.find((item) => item.id === investmentId) ?? null
  const shown = focus ? [focus] : visible

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">{focus ? focus.tool : "Baseline streams"}</h1>
            <p className="screen-note">New studies take matching weeks as baseline on day one.</p>
          </div>
          <Link href="/rollouts" className="btn btn-ghost">
            Back to Portfolio
          </Link>
        </div>

        <div className="baseline-scroll stack" style={{ gap: "1.25rem" }}>
          {shown.map((investment) => {
            const streams = matchingStreamsForTeams(workspace, investmentTeamIds(investment))
            if (streams.length === 0) {
              return (
                <p key={investment.id} className="text-sm text-muted">
                  {investment.tool}: no stream yet
                </p>
              )
            }
            return streams.map((stream) => (
              <ToolStreamCard key={`${investment.id}:${stream.id}`} workspace={workspace} investment={investment} stream={stream} today={today} />
            ))
          })}
        </div>
      </div>
    </div>
  )
}

function ToolStreamCard({
  workspace,
  investment,
  stream,
  today,
}: {
  workspace: Workspace
  investment: PortfolioInvestment
  stream: BaselineStream
  today: string
}) {
  const primary = getTemplate(stream.functionId).primaryMetricId
  const metricId = stream.metricIds.includes(primary) ? primary : stream.metricIds[0]
  const def =
    [...stream.definitions]
      .filter((item) => item.metricId === metricId)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null
  const unit = def?.unit ?? ""

  const inStream = (ids: string[]) =>
    ids
      .filter((id) => stream.teamIds.includes(id))
      .map((id) => workspace.teams.find((team) => team.id === id))
      .filter((team): team is NonNullable<typeof team> => team != null)
  const first = inStream(investment.rolloutTeamIds)
  const waits = inStream(investment.waitingTeamIds)
  const teams = [...first.map((team) => ({ team, waiting: false })), ...waits.map((team) => ({ team, waiting: true }))]

  const rows = stream.weeks.filter((week) => week.metricId === metricId)
  const weeks = [...new Set(rows.map((week) => week.weekStart))].sort()
  const lastWeek = weeks[weeks.length - 1] ?? null
  const series = weeks.map((period) => ({
    period,
    teams: teams
      .map(({ team }) => {
        const row = rows.find((week) => week.weekStart === period && week.teamId === team.id)
        return row ? { id: team.id, value: row.value } : null
      })
      .filter((row): row is { id: string; value: number } => row != null),
  }))

  const metricName = def?.name ?? metricId
  const summary = lastWeek
    ? `${metricName} by team, ${weeks.length} weeks through ${shortDate(lastWeek)}`
    : `${metricName} by team, no weeks yet`
  const next = nextRenewal(investment, today)

  return (
    <section className="card stack">
      <div className="row justify-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <div>
          <div className="row">
            <h2 className="font-semibold">{investment.tool}</h2>
            <span className="pill">{FUNCTION_LABEL[stream.functionId]}</span>
          </div>
          <p className="text-sm text-muted">{summary}</p>
          <p className="text-sm text-muted">{next ? `Renews ${shortDate(next)}` : "No renewal scheduled"}</p>
        </div>
        <StreamInfo
          weeks={weeks.length}
          retention={stream.retentionWeeks}
          updated={lastWeek ? shortDate(lastWeek) : null}
          definition={
            def
              ? `${def.name} is measured ${unit === "share" ? "as a percentage" : unit === "score" ? "as a score" : `in ${unit}`}, as defined on ${shortDate(def.effectiveFrom)}.${def.note ? ` ${def.note}` : ""}`
              : "No definition yet"
          }
        />
      </div>

      <StreamBoard
        series={series}
        unit={unit}
        label={`${def?.name ?? "Weekly outcome"} by team for ${investment.tool}`}
        useLabel={investment.kind === "training" ? "Completed" : "Use"}
        bar={investment.useThreshold}
        marker={{ period: investment.goLiveDate, label: `Live from ${shortDate(investment.goLiveDate)}` }}
        teams={teams.map(({ team, waiting }) => ({
          id: team.id,
          name: team.name,
          headcount: team.headcount,
          waiting,
          useShare: waiting ? null : teamUse(workspace, investment.id, team.id),
          value: lastWeek ? rows.find((week) => week.weekStart === lastWeek && week.teamId === team.id)?.value ?? null : null,
        }))}
      />
    </section>
  )
}

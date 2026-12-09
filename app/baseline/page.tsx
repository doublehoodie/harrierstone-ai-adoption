import Link from "next/link"
import { StreamBoard } from "@/components/stream-board"
import { StreamInfo } from "@/components/stream-info"
import { matchingStreamsForTeams, teamUse } from "@/lib/always-on"
import { shortDate } from "@/lib/dates"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL, getTemplate } from "@/lib/templates"
import { investmentTeamIds, type BaselineStream, type PortfolioInvestment, type Workspace } from "@/lib/workspace"

export default async function BaselinePage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  const workspace = getWorkspace()
  const focus = workspace.investments.find((item) => item.id === investmentId) ?? null
  const shown = focus ? [focus] : workspace.investments

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">{focus ? focus.tool : "Baseline streams"}</h1>
            <p className="screen-note">
              {focus
                ? `Weekly outcomes for the teams on ${focus.tool}, and their use of it.`
                : "Weekly outcomes and team-level use, one tool per team. New studies can take matching weeks as baseline on day one."}
            </p>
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
                  No baseline stream covers the teams on {investment.tool} yet.
                </p>
              )
            }
            return streams.map((stream) => (
              <ToolStreamCard key={`${investment.id}:${stream.id}`} workspace={workspace} investment={investment} stream={stream} />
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
}: {
  workspace: Workspace
  investment: PortfolioInvestment
  stream: BaselineStream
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

  const names = (list: typeof first) => list.map((team) => team.name).join(", ") || "none"
  const who =
    investment.kind === "training"
      ? `trained: ${names(first)}`
      : `first: ${names(first)} · waits: ${names(waits)}`
  const summary = `${who} · ${weeks.length} weeks${lastWeek ? ` · last week ${shortDate(lastWeek)}` : ""}`

  return (
    <section className="card stack">
      <div className="row justify-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <div>
          <p className="kicker">
            {FUNCTION_LABEL[stream.functionId]} · {def?.name ?? metricId}
          </p>
          <h2 className="font-semibold">{investment.tool}</h2>
          <p className="text-sm text-muted">{summary}</p>
        </div>
        <StreamInfo
          weeks={weeks.length}
          retention={stream.retentionWeeks}
          updated={lastWeek ? shortDate(lastWeek) : null}
          definition={
            def
              ? `${def.name} (${unit}). Definition from ${shortDate(def.effectiveFrom)}${def.note ? `. ${def.note}` : ""}`
              : "No metric definition on this stream yet."
          }
        />
      </div>

      <StreamBoard
        series={series}
        unit={unit}
        label={`${investment.tool} · ${def?.name ?? "weekly outcome"} by team`}
        tool={investment.tool}
        bar={investment.useThreshold}
        marker={{ period: investment.goLiveDate, label: `${investment.tool} live · ${shortDate(investment.goLiveDate)}` }}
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

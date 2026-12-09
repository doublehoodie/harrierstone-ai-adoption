import Link from "next/link"
import { StreamBoard } from "@/components/stream-board"
import { StreamInfo } from "@/components/stream-info"
import { matchingStreamsForTeams } from "@/lib/always-on"
import { shortDate } from "@/lib/dates"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { BaselineStream, WorkspaceTeam } from "@/lib/workspace"

export default async function BaselinePage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  const workspace = getWorkspace()
  const investment = workspace.investments.find((item) => item.id === investmentId) ?? null
  const matched = investment ? matchingStreamsForTeams(workspace, investment.teamIds) : []
  const streams = investment ? matched : workspace.streams

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">{investment ? investment.tool : "Baseline streams"}</h1>
            <p className="screen-note">
              {investment
                ? `Baseline for the teams on ${investment.tool}.`
                : "Live weekly outcomes and team-level use. New studies can take matching weeks as baseline on day one."}
            </p>
          </div>
          <Link href="/rollouts" className="btn btn-ghost">
            Back to Portfolio
          </Link>
        </div>

        <div className="baseline-scroll stack" style={{ gap: "1.25rem" }}>
          {investment && matched.length === 0 && (
            <p className="text-sm text-muted">No baseline stream covers the teams on {investment.tool} yet.</p>
          )}
          {streams.map((stream) => (
            <StreamLiveCard
              key={stream.id}
              stream={stream}
              teams={workspace.teams.filter(
                (team) =>
                  stream.teamIds.includes(team.id) && (!investment || investment.teamIds.includes(team.id)),
              )}
              tool={investment?.tool}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function StreamLiveCard({ stream, teams, tool }: { stream: BaselineStream; teams: WorkspaceTeam[]; tool?: string }) {
  const metricId = stream.metricIds[0]
  const def =
    [...stream.definitions]
      .filter((item) => item.metricId === metricId)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null
  const weeks = [...new Set(stream.weeks.filter((week) => week.metricId === metricId).map((week) => week.weekStart))].sort()
  const latestWeek = weeks[weeks.length - 1] ?? null
  const series = weeks.map((period) => ({
    period,
    teams: teams
      .map((team) => {
        const row = stream.weeks.find((week) => week.weekStart === period && week.teamId === team.id && week.metricId === metricId)
        return row ? { id: team.id, name: team.name, value: row.value } : null
      })
      .filter((row): row is { id: string; name: string; value: number } => row != null),
  }))

  const latestUse = teams.map((team) => {
    const row = latestWeek
      ? stream.weeks.find((week) => week.weekStart === latestWeek && week.teamId === team.id && week.metricId === metricId)
      : null
    return { team, useShare: row?.useShare ?? null, value: row?.value ?? null }
  })

  const unit = def?.unit ?? ""
  const retention = stream.retentionWeeks

  return (
    <section className="card stack">
      <div className="row justify-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <div>
          <p className="kicker">{tool ? `${tool} · ` : ""}{FUNCTION_LABEL[stream.functionId]} · live</p>
          <h2 className="font-semibold">{stream.name}</h2>
        </div>
        <StreamInfo
          weeks={weeks.length}
          retention={retention}
          updated={latestWeek ? shortDate(latestWeek) : null}
          definition={
            def
              ? `${def.name} (${unit}). Definition from ${def.effectiveFrom}${def.note ? `. ${def.note}` : ""}`
              : "No metric definition on this stream yet."
          }
        />
      </div>

      <StreamBoard
        series={series}
        unit={unit}
        label={`${stream.name} weekly outcomes`}
        latest={latestUse.map(({ team, useShare, value }) => ({
          id: team.id,
          name: team.name,
          headcount: team.headcount,
          useShare,
          value,
        }))}
      />
    </section>
  )
}

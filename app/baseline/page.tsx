import Link from "next/link"
import { StreamChart } from "@/components/stream-chart"
import { shortDate } from "@/lib/dates"
import { formatPct, formatValue } from "@/lib/format"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"
import type { BaselineStream, WorkspaceTeam } from "@/lib/workspace"

export default async function BaselinePage() {
  const workspace = getWorkspace()
  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Baseline streams</h1>
            <p className="screen-note">Live weekly outcomes and team-level use. New studies can take matching weeks as baseline on day one.</p>
          </div>
          <Link href="/rollouts" className="btn btn-ghost">
            Back to Portfolio
          </Link>
        </div>

        <div className="baseline-scroll stack" style={{ gap: "1.25rem" }}>
          {workspace.streams.map((stream) => (
            <StreamLiveCard
              key={stream.id}
              stream={stream}
              teams={workspace.teams.filter((team) => stream.teamIds.includes(team.id))}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function StreamLiveCard({ stream, teams }: { stream: BaselineStream; teams: WorkspaceTeam[] }) {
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
          <p className="kicker">{FUNCTION_LABEL[stream.functionId]} · live</p>
          <h2 className="font-semibold">{stream.name}</h2>
        </div>
        <p className="text-sm text-muted">
          {weeks.length} weeks on file · keep last {retention}
          {latestWeek ? ` · updated ${shortDate(latestWeek)}` : ""}
        </p>
      </div>

      <p className="text-sm">
        {def ? (
          <>
            {def.name} ({unit}) · definition from {def.effectiveFrom}
            {def.note ? ` · ${def.note}` : ""}
          </>
        ) : (
          "No metric definition on this stream yet."
        )}
      </p>

      <StreamChart series={series} unit={unit} label={`${stream.name} weekly outcomes`} />

      <div className="grid-2">
        {latestUse.map(({ team, useShare, value }) => (
          <div key={team.id} className="stack" style={{ gap: "0.25rem" }}>
            <p className="font-semibold">{team.name}</p>
            <p className="text-sm">
              Latest: {value == null ? "—" : `${formatValue(value, unit)}${unit ? ` ${unit}` : ""}`}
            </p>
            <p className="text-sm text-muted">
              Use: {useShare == null ? "Not on file" : formatPct(useShare)} · {team.headcount} people
            </p>
            {useShare != null && (
              <div className="stream-use-meter" aria-hidden>
                <span style={{ width: `${Math.max(0, Math.min(100, useShare * 100))}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

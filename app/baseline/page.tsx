import Link from "next/link"
import { StreamLiveBlock } from "@/components/stream-live-block"
import { shortDate } from "@/lib/dates"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"

export default async function BaselinePage() {
  const workspace = getWorkspace()
  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Baseline streams</h1>
            <p className="screen-note">Live weekly outcomes and team-level use. Zoom and pan each chart; collapse a stream to focus.</p>
          </div>
          <Link href="/rollouts" className="btn btn-ghost">
            Back to Portfolio
          </Link>
        </div>

        <div className="baseline-scroll stack" style={{ gap: "1.25rem" }}>
          {workspace.streams.map((stream, index) => {
            const teams = workspace.teams.filter((team) => stream.teamIds.includes(team.id))
            const metricId = stream.metricIds[0]
            const def =
              [...stream.definitions]
                .filter((item) => item.metricId === metricId)
                .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null
            const weeks = [
              ...new Set(stream.weeks.filter((week) => week.metricId === metricId).map((week) => week.weekStart)),
            ].sort()
            const latestWeek = weeks[weeks.length - 1] ?? null
            const series = weeks.map((period) => ({
              period,
              teams: teams
                .map((team) => {
                  const row = stream.weeks.find(
                    (week) => week.weekStart === period && week.teamId === team.id && week.metricId === metricId,
                  )
                  return row ? { id: team.id, name: team.name, value: row.value } : null
                })
                .filter((row): row is { id: string; name: string; value: number } => row != null),
            }))
            const latestUse = teams.map((team) => {
              const row = latestWeek
                ? stream.weeks.find(
                    (week) => week.weekStart === latestWeek && week.teamId === team.id && week.metricId === metricId,
                  )
                : null
              return {
                id: team.id,
                name: team.name,
                headcount: team.headcount,
                useShare: row?.useShare ?? null,
                value: row?.value ?? null,
              }
            })
            const unit = def?.unit ?? ""
            return (
              <StreamLiveBlock
                key={stream.id}
                functionLabel={FUNCTION_LABEL[stream.functionId]}
                name={stream.name}
                meta={`${weeks.length} weeks on file · keep last ${stream.retentionWeeks}${latestWeek ? ` · updated ${shortDate(latestWeek)}` : ""}`}
                definitionLine={
                  def
                    ? `${def.name} (${unit}) · definition from ${def.effectiveFrom}${def.note ? ` · ${def.note}` : ""}`
                    : "No metric definition on this stream yet."
                }
                series={series}
                unit={unit}
                latestUse={latestUse}
                defaultOpen={index === 0}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}

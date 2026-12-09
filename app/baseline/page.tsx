import Link from "next/link"
import { getWorkspace } from "@/lib/store"
import { FUNCTION_LABEL } from "@/lib/templates"

export default async function BaselinePage() {
  const workspace = getWorkspace()
  return (
    <div className="study-frame">
      <div className="shell study-frame-inner stack" style={{ gap: "1.25rem" }}>
        <div className="workspace-top justify-between">
          <div className="min-w-0">
            <h1 className="screen-title">Baseline streams</h1>
            <p className="screen-note">
              Always-on weekly outcomes and team-level use. New studies can take matching weeks as baseline on day one. Definitions are versioned; the last {workspace.streams[0]?.retentionWeeks ?? 52} weeks are kept.
            </p>
          </div>
          <Link href="/rollouts" className="btn btn-ghost">
            Back to Portfolio
          </Link>
        </div>

        {workspace.streams.map((stream) => {
          const teamNames = workspace.teams.filter((team) => stream.teamIds.includes(team.id)).map((team) => team.name)
          const weeks = new Set(stream.weeks.map((week) => week.weekStart)).size
          return (
            <section key={stream.id} className="card stack">
              <p className="kicker">{FUNCTION_LABEL[stream.functionId]}</p>
              <h2 className="font-semibold">{stream.name}</h2>
              <p className="text-sm text-muted">
                Teams: {teamNames.join(", ")}. Metrics: {stream.metricIds.join(", ")}. {weeks} weeks on file.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {stream.definitions.map((def) => (
                  <li key={def.versionId}>
                    {def.name} · version from {def.effectiveFrom}
                    {def.note ? ` · ${def.note}` : ""}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">
                Connectors when available; otherwise upload a regular CSV of team-level weeks. Stream weeks dated before a study&apos;s rollout count as baseline only under a definition that existed before the study was created.
              </p>
            </section>
          )
        })}
      </div>
    </div>
  )
}

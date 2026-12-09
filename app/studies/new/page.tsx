import { NewStudyForm } from "@/components/client"
import { matchingStreamsForTeams } from "@/lib/always-on"
import { todayISO } from "@/lib/dates"
import { getWorkspace } from "@/lib/store"
import { investmentTeamIds } from "@/lib/workspace"

export default async function NewStudyPage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  const workspace = getWorkspace()
  const investment = workspace.investments.find((item) => item.id === investmentId) ?? null
  const teamIds = investment ? investmentTeamIds(investment) : []
  const streams = investment ? matchingStreamsForTeams(workspace, teamIds) : []
  const names = (ids: string[]) => ids.map((id) => workspace.teams.find((team) => team.id === id)?.name ?? id)
  const firstNames = investment ? names(investment.rolloutTeamIds) : []
  const waitingNames = investment ? names(investment.waitingTeamIds) : []

  return (
    <div className="shell py-10">
      <h1 className="screen-title">{investment ? `Study ${investment.tool}` : "New study"}</h1>
      <p className="screen-note">
        About a minute: choose the question, describe the rollout, and open a starter chain.
        {investment
          ? " Tool, vendor, cost, seats and teams come from the portfolio investment."
          : " Fill company, owner and dates on the Investment node after the starter opens."}
      </p>
      {investment && (
        <div className="card stack mt-6 max-w-3xl">
          <p className="kicker">From portfolio</p>
          <p className="text-sm">
            {investment.tool} · {investment.vendor} · {investment.seats ? `${investment.seats} seats · ` : ""}
            first: {firstNames.join(", ") || "none"} · held back: {waitingNames.join(", ") || "none"}
          </p>
          <p className="text-sm text-muted">
            {streams.length > 0
              ? `Matching baseline stream: ${streams.map((item) => item.name).join(", ")}. Eligible weeks attach for both groups when the canvas opens.`
              : "No matching always-on baseline for these teams yet. The study can still capture a baseline forward."}
          </p>
        </div>
      )}
      <div className="mt-8 max-w-3xl">
        <NewStudyForm
          defaultDate={todayISO()}
          investment={
            investment
              ? {
                  id: investment.id,
                  company: workspace.company,
                  tool: investment.tool,
                  vendor: investment.vendor,
                  kind: investment.kind,
                  functionId: investment.functionId,
                  seats: investment.seats,
                  costAnnual: investment.costAnnual,
                  owner: investment.owner,
                  teamIds,
                  name: investment.name,
                  hasBaseline: streams.length > 0,
                  baselineNames: streams.map((item) => item.name),
                  teamNames: [...firstNames, ...waitingNames],
                }
              : null
          }
        />
      </div>
    </div>
  )
}

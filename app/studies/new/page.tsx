import { NewStudyForm } from "@/components/client"
import { matchingStreamsForTeams } from "@/lib/always-on"
import { todayISO } from "@/lib/dates"
import { getWorkspace } from "@/lib/store"

export default async function NewStudyPage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  const workspace = getWorkspace()
  const investment = workspace.investments.find((item) => item.id === investmentId) ?? null
  const streams = investment ? matchingStreamsForTeams(workspace, investment.teamIds) : []
  const teamNames = investment
    ? workspace.teams.filter((team) => investment.teamIds.includes(team.id)).map((team) => team.name)
    : []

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
            {teamNames.join(", ") || "teams TBD"}
          </p>
          <p className="text-sm text-muted">
            {streams.length > 0
              ? `Matching baseline stream: ${streams.map((item) => item.name).join(", ")}. Eligible weeks can attach when the canvas opens.`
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
                  tool: investment.tool,
                  vendor: investment.vendor,
                  kind: investment.kind,
                  functionId: investment.functionId,
                  seats: investment.seats,
                  costAnnual: investment.costAnnual,
                  owner: investment.owner,
                  teamIds: investment.teamIds,
                  name: investment.name,
                  hasBaseline: streams.length > 0,
                  baselineNames: streams.map((item) => item.name),
                  teamNames,
                }
              : null
          }
        />
      </div>
    </div>
  )
}

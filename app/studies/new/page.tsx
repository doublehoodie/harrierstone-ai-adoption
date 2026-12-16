import { NewStudyForm } from "@/components/client"
import { matchingStreamsForTeams } from "@/lib/always-on"
import { templateForInvestment } from "@/lib/chain-templates"
import { todayISO } from "@/lib/dates"
import { formatMoney } from "@/lib/format"
import { redirect } from "next/navigation"
import { getWorkspace, shows } from "@/lib/store"
import { investmentTeamIds } from "@/lib/workspace"

export default async function NewStudyPage({ searchParams }: { searchParams: Promise<{ investment?: string }> }) {
  const { investment: investmentId } = await searchParams
  if (!(await shows("study.edit"))) redirect("/rollouts")
  const workspace = await getWorkspace()
  const investment = workspace.investments.find((item) => item.id === investmentId) ?? null
  const teamIds = investment ? investmentTeamIds(investment) : []
  const streams = investment ? matchingStreamsForTeams(workspace, teamIds) : []
  const names = (ids: string[]) => ids.map((id) => workspace.teams.find((team) => team.id === id)?.name ?? id)
  const firstNames = investment ? names(investment.rolloutTeamIds) : []
  const waitingNames = investment ? names(investment.waitingTeamIds) : []

  return (
    <div className="shell py-10">
      <h1 className="screen-title">{investment ? `Study ${investment.tool}` : "New study"}</h1>
      {investment && (
        <div className="card stack mt-6 max-w-3xl">
          <p className="kicker">From portfolio</p>
          <dl className="facts">
            <div>
              <dt>Vendor</dt>
              <dd>{investment.vendor}</dd>
            </div>
            {investment.seats ? (
              <div>
                <dt>Seats</dt>
                <dd>{investment.seats}</dd>
              </div>
            ) : null}
            {investment.costAnnual ? (
              <div>
                <dt>Annual cost</dt>
                <dd>{formatMoney(investment.costAnnual)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Gets it first</dt>
              <dd>{firstNames.join(", ") || "No groups yet. Add a team on the canvas."}</dd>
            </div>
            <div>
              <dt>Waits</dt>
              <dd>{waitingNames.join(", ") || "No one waits. Everyone gets it at once."}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted">
            {streams.length > 0
              ? `Baseline stream: ${streams.map((item) => item.name).join(", ")}. Matching weeks attach for both groups.`
              : "No baseline stream yet. Add one on Baseline."}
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
                  teamIds,
                  name: investment.name,
                  hasBaseline: streams.length > 0,
                  baselineNames: streams.map((item) => item.name),
                  teamNames: [...firstNames, ...waitingNames],
                }
              : null
          }
          presetId={investment ? templateForInvestment(investment.functionId, investment.kind) : null}
          savedTemplates={workspace.templates.map((item) => ({
            id: item.id,
            name: item.name,
            blurb: `${item.teams.length} groups, ${item.metrics.length} outcomes`,
            kinds: item.nodes.map((node) => node.kind).filter((kind, index, list) => list.indexOf(kind) === index),
            functionId: item.functionId,
            investmentKind: item.investmentKind,
            question: item.question,
            category: item.category,
          }))}
          customTemplates={workspace.customTemplates}
          categories={workspace.templateCategories}
          labels={workspace.templateLabels}
        />
      </div>
    </div>
  )
}

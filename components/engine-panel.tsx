import Link from "next/link"
import { analyze, calculation } from "@/lib/analysis"
import { formatMoney, formatValue } from "@/lib/format"
import type { Study } from "@/lib/types"

export function EnginePanel({ study }: { study: Study }) {
  const calc = calculation(study)
  const report = analyze(study)
  const primary = report.primary
  const metric = calc.metrics.find((item) => item.primary) ?? calc.metrics[0]
  const dropped = calc.rows.filter((row) => row.included === 0).length
  const kept = calc.rows.length - dropped
  const excluded = calc.teams.filter((team) => !team.included)
  const denominator = study.metrics.find((item) => item.costDenominator)

  const filled =
    primary?.pre.treatment == null
      ? "Not enough closed weeks to fill the formula."
      : [
          `preT = ${num(primary.pre.treatment, primary.unit)}`,
          `postT = ${num(primary.post.treatment, primary.unit)}`,
          `preC = ${num(primary.pre.control, primary.unit)}`,
          `postC = ${num(primary.post.control, primary.unit)}`,
          `did = ${num(primary.did, primary.unit)}`,
          `range = ${num(primary.ciLow, primary.unit)} to ${num(primary.ciHigh, primary.unit)}`,
        ].join("\n")

  return (
    <details className="engine no-print">
      <summary>How this was calculated</summary>
      <div className="stack mt-3 text-sm leading-relaxed">
        <p>
          The number is the change for Gets it first minus the change for Waits over the same weeks. Each week counts equally. Inside a week, each team counts by the number of observations on that row. A row under the privacy floor is left out, and a week is left out when the included observations add up to less than the floor. The range is how much those weekly results bounced. It is not proof the tool caused the change.
        </p>
        <p>
          The reading stays a description when the metric or the groups were changed after they were confirmed, when everyone got it at once, when the range still includes both no change and the smallest change worth paying for, or when the groups are too small to see that change. Groups under {study.privacyFloor} are hidden before any of this runs.
        </p>
        {report.power && <p>{report.power.note}</p>}
        <p>The short check-in uses the same six questions every time. It does not enter the change.</p>
        <p>
          <Link href={`/notice/${study.id}`}>Employee notice</Link>
        </p>
      </div>
      <p className="text-sm text-muted">
        The same calculation the workbook repeats. This window reads the study. It does not change it.
      </p>
      <pre className="engine-code">{FORMULA}</pre>
      <pre className="engine-code">{filled}</pre>
      <dl className="engine-facts">
        <div>
          <dt>Primary metric</dt>
          <dd>
            {metric ? `${metric.name} (${metric.direction === "lower_better" ? "lower is better" : "higher is better"})` : "No primary metric yet. Set it before go-live."}
          </dd>
        </div>
        <div>
          <dt>Privacy floor</dt>
          <dd>{calc.floor} people. A row or a week under that floor is left out.</dd>
        </div>
        <div>
          <dt>Rows</dt>
          <dd>
            {kept} kept, {dropped} dropped.
          </dd>
        </div>
        <div>
          <dt>Comparison</dt>
          <dd>{calc.comparison ? "Gets it first against Waits." : "Before and after only. The formula cannot separate the rollout from other changes."}</dd>
        </div>
        <div>
          <dt>Teams left out</dt>
          <dd>
            {excluded.length === 0 ? (
              "No teams left out."
            ) : (
              <ul>
                {excluded.map((team) => (
                  <li key={team.name}>{`${team.name}: ${team.reason}`}</li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div>
          <dt>Rules fired</dt>
          <dd>{report.rules.length ? report.rules.join(", ") : "No rules fired."}</dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>
            {denominator
              ? `Pay, then pay plus tool spend, divided by weekly ${denominator.costUnit}. Gets it first only.`
              : "No volume metric is marked as the cost denominator."}
            {report.costs.length > 0 &&
              ` ${report.costs.map((row) => `${row.label}: ${row.cost == null ? "No rate yet. Add it on Value." : formatMoney(row.cost)} per ${row.unit}`).join(". ")}.`}
          </dd>
        </div>
        <div>
          <dt>Return</dt>
          <dd>Not computed. The dollar stays blank until the company states how a movement becomes money.</dd>
        </div>
      </dl>
      {study.roles.length > 0 && (
        <ul className="engine-roles">
          {study.roles.slice(0, 12).map((role) => (
            <li key={role.id}>
              <span className="font-semibold">{role.title}</span>
              <span className="text-sm text-muted">
                {role.onetTitle ? ` ${role.onetCode} ${role.onetTitle}` : " Waiting for a person"}
              </span>
              {role.tasks.length > 0 && (
                <span className="block text-sm text-muted">
                  {role.tasks
                    .slice(0, 3)
                    .map((task) => (task.name.length > 72 ? `${task.name.slice(0, 69)}…` : task.name))
                    .join(", ")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

function num(value: number | null, unit: string): string {
  if (value == null) return "Not measured yet."
  return formatValue(value, unit)
}

const FORMULA = `did = (postT - preT) - (postC - preC)
se = sqrt(varPreT / nPreT + varPostT / nPostT + varPreC / nPreC + varPostC / nPostC)
range = did ± tCrit(df) * se
human = headcount * weeklyLoadedCost / weeklyVolumeBefore
humanAi = (headcount * weeklyLoadedCost + toolSpend / postWeeks) / weeklyVolumeAfter
agent = agentSpend / agentUnits`

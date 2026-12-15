import { addDays, mondayOf, todayISO } from "./dates"
import { nextRenewal } from "./renewals"
import { rolloutFinished } from "./progress"
import type { Direction, OutcomePoint, Study, UsagePoint } from "./types"
import {
  BENCHMARK_MIN_COMPANIES,
  type BaselineStream,
  type BenchmarkPeer,
  type MetricDefinitionVersion,
  type PortfolioInvestment,
  type StreamUseWeek,
  type StreamWeek,
  type Workspace,
} from "./workspace"

/** Portfolio study status shown on an investment card. */
export type InvestmentStudyStatus = "never" | "live" | "ended"

export function investmentStudyStatus(investment: PortfolioInvestment, study: Study | null): InvestmentStudyStatus {
  if (!study || !investment.studyId) return "never"
  if (rolloutFinished(study)) return "ended"
  if (study.wentLiveAt || study.design.locked) return "live"
  return "never"
}

export function renewalDueSoon(investment: PortfolioInvestment, leadDays: number, today = todayISO()): boolean {
  const next = nextRenewal(investment, today)
  if (!next) return false
  const days = daysUntil(today, next)
  return days >= 0 && days <= leadDays
}

export function daysUntil(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`).getTime()
  const b = new Date(`${to}T00:00:00Z`).getTime()
  return Math.round((b - a) / 86_400_000)
}

export function matchingStreamsForTeams(
  workspace: Workspace,
  teamIds: string[],
  metricIds?: string[],
): BaselineStream[] {
  const wanted = new Set(teamIds)
  return workspace.streams.filter((stream) => {
    const overlap = stream.teamIds.some((id) => wanted.has(id))
    if (!overlap) return false
    if (!metricIds?.length) return true
    return metricIds.some((id) => stream.metricIds.includes(id))
  })
}

export function currentDefinition(stream: BaselineStream, metricId: string, asOf = todayISO()): MetricDefinitionVersion | null {
  const versions = stream.definitions
    .filter((item) => item.metricId === metricId && item.effectiveFrom <= asOf)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
  return versions[0] ?? null
}

/**
 * Stream integrity (PRODUCT_PLAN §9 Baseline from streams):
 * 1. Pre-rollout weeks count as baseline only under a definition that existed before the study was created.
 * 2. Post-rollout weeks loaded before lock still trigger the retrospective withhold.
 * 3. A definition effective after the study was created does not count.
 */
export function classifyStreamWeek(input: {
  week: StreamWeek
  definitions: MetricDefinitionVersion[]
  studyCreatedAt: string
  rolloutDate: string
}): "baseline" | "post_rollout" | "rejected_definition" {
  const createdDay = input.studyCreatedAt.slice(0, 10)
  const def = input.definitions.find((item) => item.versionId === input.week.definitionVersionId)
  if (!def || def.effectiveFrom > createdDay) return "rejected_definition"
  if (input.week.weekStart >= input.rolloutDate) return "post_rollout"
  return "baseline"
}

export function eligibleBaselineWeeks(input: {
  stream: BaselineStream
  metricId: string
  studyCreatedAt: string
  rolloutDate: string
  teamIds?: string[]
}): { baseline: StreamWeek[]; postRollout: StreamWeek[]; rejected: StreamWeek[] } {
  const teamFilter = input.teamIds ? new Set(input.teamIds) : null
  const baseline: StreamWeek[] = []
  const postRollout: StreamWeek[] = []
  const rejected: StreamWeek[] = []
  for (const week of input.stream.weeks) {
    if (week.metricId !== input.metricId) continue
    if (teamFilter && !teamFilter.has(week.teamId)) continue
    const kind = classifyStreamWeek({
      week,
      definitions: input.stream.definitions,
      studyCreatedAt: input.studyCreatedAt,
      rolloutDate: input.rolloutDate,
    })
    if (kind === "baseline") baseline.push(week)
    else if (kind === "post_rollout") postRollout.push(week)
    else rejected.push(week)
  }
  return { baseline, postRollout, rejected }
}

/** Apply eligible stream weeks onto a study. Post-rollout weeks set retrospective. */
export function attachStreamBaseline(
  study: Study,
  stream: BaselineStream,
  metricId: string,
): { attached: number; retrospective: boolean; versionId: string | null } {
  const { baseline, postRollout } = eligibleBaselineWeeks({
    stream,
    metricId,
    studyCreatedAt: study.createdAt,
    rolloutDate: study.design.rolloutDate,
    teamIds: study.teams.map((team) => team.id),
  })
  const def =
    baseline[0]
      ? stream.definitions.find((item) => item.versionId === baseline[0].definitionVersionId) ?? null
      : currentDefinition(stream, metricId, study.createdAt.slice(0, 10))

  const outcomes: OutcomePoint[] = baseline.map((week) => ({
    period: week.weekStart,
    teamId: week.teamId,
    metricId: week.metricId,
    value: week.value,
    n: Math.max(5, study.teams.find((team) => team.id === week.teamId)?.headcount ?? 5),
  }))
  const baselineKeys = new Set(baseline.map((week) => `${week.weekStart}:${week.teamId}`))
  const usage: UsagePoint[] = study.portfolioInvestmentId
    ? stream.use
        .filter((row) => row.investmentId === study.portfolioInvestmentId && baselineKeys.has(`${row.weekStart}:${row.teamId}`))
        .map((row) => {
          const headcount = study.teams.find((team) => team.id === row.teamId)?.headcount ?? 5
          return {
            period: row.weekStart,
            teamId: row.teamId,
            activeUsers: Math.round(headcount * row.share),
            sessionsPerUser: 4,
            breadth: 0.5,
            seatCost: 0,
            tokenCost: 0,
          }
        })
    : []

  // Replace overlapping periods for this metric; keep other metrics.
  const keepOutcomes = study.outcomes.filter(
    (row) => row.metricId !== metricId || !outcomes.some((item) => item.period === row.period && item.teamId === row.teamId),
  )
  study.outcomes = [...keepOutcomes, ...outcomes]
  if (usage.length > 0) {
    const keepUsage = study.usage.filter((row) => !usage.some((item) => item.period === row.period && item.teamId === row.teamId))
    study.usage = [...keepUsage, ...usage]
  }
  if (outcomes.length > 0 && study.origin.outcomes === "none") study.origin.outcomes = "upload"
  study.design.baselineMode = "past"
  study.baselineFromStream = {
    streamId: stream.id,
    streamName: stream.name,
    metricId,
    definitionVersionId: def?.versionId ?? null,
    definitionEffectiveFrom: def?.effectiveFrom ?? null,
    weeksAttached: outcomes.length,
  }
  const retrospective = postRollout.length > 0
  if (retrospective) study.design.retrospective = true
  return { attached: outcomes.length, retrospective, versionId: def?.versionId ?? null }
}

export function trimStreamRetention(stream: BaselineStream, today = todayISO()): void {
  const keepFrom = addDays(mondayOf(today), -(stream.retentionWeeks - 1) * 7)
  stream.weeks = stream.weeks.filter((week) => week.weekStart >= keepFrom)
  stream.use = stream.use.filter((row) => row.weekStart >= keepFrom)
}

/** Weeks the portfolio averages use over. */
export const USE_WINDOW_WEEKS = 4

function useRows(workspace: Workspace, investmentId: string): StreamUseWeek[] {
  return workspace.streams.flatMap((stream) => stream.use.filter((row) => row.investmentId === investmentId))
}

function latestWeeks(rows: StreamUseWeek[], count: number): Set<string> {
  return new Set([...new Set(rows.map((row) => row.weekStart))].sort().slice(-count))
}

/** One team's use of one investment, averaged over its latest weeks on file. */
export function teamUse(workspace: Workspace, investmentId: string, teamId: string, weeks = USE_WINDOW_WEEKS): number | null {
  const rows = useRows(workspace, investmentId).filter((row) => row.teamId === teamId)
  const keep = latestWeeks(rows, weeks)
  const kept = rows.filter((row) => keep.has(row.weekStart))
  if (kept.length === 0) return null
  return kept.reduce((sum, row) => sum + row.share, 0) / kept.length
}

/** Headcount-weighted use across the first-wave teams over the latest weeks on file. */
export function investmentUse(
  workspace: Workspace,
  investment: PortfolioInvestment,
  weeks = USE_WINDOW_WEEKS,
): { share: number | null; used: number | null; people: number } {
  const headcount = new Map(workspace.teams.map((team) => [team.id, team.headcount]))
  const people = investment.rolloutTeamIds.reduce((sum, id) => sum + (headcount.get(id) ?? 0), 0)
  const first = new Set(investment.rolloutTeamIds)
  const rows = useRows(workspace, investment.id).filter((row) => first.has(row.teamId))
  const keep = latestWeeks(rows, weeks)
  let weighted = 0
  let weight = 0
  for (const row of rows) {
    if (!keep.has(row.weekStart)) continue
    const size = headcount.get(row.teamId) ?? 0
    weighted += size * row.share
    weight += size
  }
  if (weight === 0) return { share: null, used: null, people }
  const share = weighted / weight
  return { share, used: Math.round(share * people), people }
}

export function mainRolloutOnet(study: Study): string | null {
  const treatment = study.teams.filter((team) => team.arm === "treatment")
  if (treatment.length === 0) return null
  const largest = [...treatment].sort((a, b) => b.headcount - a.headcount)[0]
  const role = study.roles.find((item) => item.id === largest.roleId)
  return role?.onetCode ?? null
}

export type BenchmarkResult =
  | {
      status: "ok"
      sample: true
      label: "Sample peers"
      companies: number
      low: number
      mid: number
      high: number
      unit: string
    }
  | { status: "insufficient"; reason: "Not enough peers yet" }

/**
 * Peers must match metric definition id AND the main rollout role's O*NET code.
 * No metric-only fallback. Demo peers are always labeled Sample peers.
 */
export function peerBenchmark(
  study: Study,
  peers: BenchmarkPeer[],
  privacyFloor: number,
  metricId: string | null = study.primaryMetricId,
): BenchmarkResult {
  if (!metricId) return { status: "insufficient", reason: "Not enough peers yet" }
  const onet = mainRolloutOnet(study)
  if (!onet) return { status: "insufficient", reason: "Not enough peers yet" }

  const matched = peers.filter(
    (peer) =>
      peer.metricId === metricId &&
      peer.onetCode === onet &&
      peer.groupMinHeadcount >= privacyFloor &&
      peer.demo === true,
  )
  const companies = new Set(matched.map((peer) => peer.companyKey)).size
  if (companies < BENCHMARK_MIN_COMPANIES || matched.length < BENCHMARK_MIN_COMPANIES) {
    return { status: "insufficient", reason: "Not enough peers yet" }
  }

  const lows = matched.map((peer) => peer.ciLow).sort((a, b) => a - b)
  const highs = matched.map((peer) => peer.ciHigh).sort((a, b) => a - b)
  const mids = matched.map((peer) => peer.did).sort((a, b) => a - b)
  const unit = study.metrics.find((metric) => metric.id === metricId)?.unit ?? ""
  return {
    status: "ok",
    sample: true,
    label: "Sample peers",
    companies,
    low: lows[0],
    mid: mids[Math.floor(mids.length / 2)],
    high: highs[highs.length - 1],
    unit,
  }
}

export function definitionDraft(input: {
  metricId: string
  name: string
  unit: string
  direction: Direction
  effectiveFrom: string
  note?: string
}): MetricDefinitionVersion {
  return {
    versionId: `${input.metricId}@${input.effectiveFrom}`,
    metricId: input.metricId,
    name: input.name,
    unit: input.unit,
    direction: input.direction,
    effectiveFrom: input.effectiveFrom,
    note: input.note,
  }
}

export type { BaselineStream, BenchmarkPeer, MetricDefinitionVersion, PortfolioInvestment, StreamUseWeek, StreamWeek }

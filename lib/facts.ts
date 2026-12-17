import { CHECKIN_QUESTIONS, PULSE_ITEMS, fillTool } from "./checkin"
import { mondayOf } from "./dates"
import type { Arm, ChainNode, CheckIn, ConditionRating, OutcomePoint, PulseScore, PulseWave, Study, SuppressedScore, UsagePoint } from "./types"

/*
 * How weekly facts reach a study. Facts are the company's uploaded measurements; a study picks the ones
 * for its own teams, tool and metrics each time it is read. Rows that came from facts carry `upload`,
 * so they are dropped again before the study is saved and a rolled-back file disappears everywhere.
 * Where a fact and a row stored in the study share a week and team, the fact wins.
 */

export interface StoredFact {
  week: string
  team: string
  metric: string
  tool: string
  value: number
  n: number | null
  source: string
  uploadId: string
}

export function applyFacts(study: Study, facts: StoredFact[]): Study {
  if (facts.length === 0) return study
  const teams = new Map(study.teams.map((team) => [team.name.trim().toLowerCase(), team]))
  const tool = study.tool.trim().toLowerCase()
  const forTool = (fact: StoredFact) => fact.tool === "" || fact.tool.trim().toLowerCase() === tool
  const floor = study.privacyFloor
  const metricId = new Map<string, string>()
  for (const metric of study.metrics) {
    metricId.set(metric.id.toLowerCase(), metric.id)
    metricId.set(metric.name.trim().toLowerCase(), metric.id)
  }

  const outcomes: OutcomePoint[] = []
  const usage = new Map<string, UsagePoint>()
  const checkIns = new Map<string, CheckIn>()
  const firstTreatment = study.teams.find((team) => team.arm === "treatment")
  const answers: TeamAverage[] = []

  for (const fact of facts) {
    if (fact.source === "outcomes") {
      const team = teams.get(fact.team.toLowerCase())
      const metric = metricId.get(fact.metric.toLowerCase())
      if (!team || !metric || team.headcount < floor) continue
      const n = fact.n ?? team.headcount
      if (n < floor) continue
      outcomes.push({ period: fact.week, teamId: team.id, metricId: metric, value: fact.value, n, upload: fact.uploadId })
      continue
    }
    if (fact.source === "usage" || fact.source === "spend") {
      if (!forTool(fact)) continue
      const team = fact.team === "" && fact.source === "spend" ? firstTreatment : teams.get(fact.team.toLowerCase())
      if (!team || team.headcount < floor) continue
      const key = `${fact.week}|${team.id}`
      const point =
        usage.get(key) ??
        ({ period: fact.week, teamId: team.id, activeUsers: 0, sessionsPerUser: 0, breadth: 0, seatCost: 0, tokenCost: 0, upload: fact.uploadId } satisfies UsagePoint)
      if (fact.metric === "usage.active_users") point.activeUsers = fact.value
      else if (fact.metric === "usage.sessions_per_user") point.sessionsPerUser = fact.value
      else if (fact.metric === "usage.breadth") point.breadth = Math.max(0, Math.min(1, fact.value))
      else if (fact.metric === "spend.seats") point.seatCost += fact.value
      else if (fact.metric === "spend.tokens") point.tokenCost += fact.value
      else continue
      usage.set(key, point)
      continue
    }
    if (fact.source === "checkins") {
      if (!forTool(fact)) continue
      const team = teams.get(fact.team.toLowerCase())
      if (!team) continue
      const entry = checkIns.get(fact.week) ?? { period: fact.week, invited: 0, replies: 0, upload: fact.uploadId }
      if (fact.metric === "checkin.invited") entry.invited += fact.value
      else if (fact.metric === "checkin.replies") entry.replies += fact.value
      else {
        const number = Number(fact.metric.match(/^checkin\.q(\d)$/)?.[1])
        if (number >= 1 && number <= CHECKIN_QUESTIONS.length && fact.n != null && fact.n >= floor) {
          answers.push({ week: fact.week, teamId: team.id, number, mean: fact.value, n: fact.n })
        }
        continue
      }
      checkIns.set(fact.week, entry)
    }
  }

  const pulses = pulsesFromAnswers(study, answers, checkIns)
  const ratings = ratingsFromAnswers(study, answers)

  const outcomeKeys = new Set(outcomes.map((point) => `${point.period}|${point.teamId}|${point.metricId}`))
  const usageKeys = new Set(usage.keys())
  const coveredOutcome = (point: OutcomePoint) => outcomeKeys.has(`${point.period}|${point.teamId}|${point.metricId}`)
  const coveredUsage = (point: UsagePoint) => usageKeys.has(`${point.period}|${point.teamId}`)
  const coveredCheckIn = (point: CheckIn) => checkIns.has(point.period)
  const storedOutcomes = study.outcomes ?? []
  const storedUsage = study.usage ?? []
  const storedCheckIns = study.checkIns ?? []
  const next: Study = {
    ...study,
    outcomes: [...storedOutcomes.filter((point) => !coveredOutcome(point)), ...outcomes],
    usage: [...storedUsage.filter((point) => !coveredUsage(point)), ...usage.values()],
    checkIns: [...storedCheckIns.filter((point) => !coveredCheckIn(point)), ...checkIns.values()].sort((a, b) => a.period.localeCompare(b.period)),
    shadowedByFacts: {
      outcomes: storedOutcomes.filter(coveredOutcome),
      usage: storedUsage.filter(coveredUsage),
      checkIns: storedCheckIns.filter(coveredCheckIn),
      ...(pulses.length > 0 ? { pulses: study.pulses ?? [] } : {}),
      ...(ratings.size > 0 ? { ratings: true } : {}),
    },
    origin: { ...study.origin },
  }
  if (pulses.length > 0) {
    next.pulses = pulses
    next.origin.pulse = "upload"
  }
  if (ratings.size > 0 && study.graph) {
    next.graph = {
      ...study.graph,
      nodes: study.graph.nodes.map((node) => {
        const rated = node.kind === "condition" && node.conditionId ? ratings.get(node.conditionId) : undefined
        return rated ? { ...node, ratings: rated } : node
      }),
    }
  }
  if (outcomes.length > 0 && next.origin.outcomes === "none") next.origin.outcomes = "upload"
  if (usage.size > 0 && next.origin.usage === "none") next.origin.usage = "upload"
  return next
}

/** The study as it is stored: without the rows rebuilt from facts, and with the stored rows they covered put back. */
export function stripFactRows(study: Study): Study {
  const fromFacts = [...(study.outcomes ?? []), ...(study.usage ?? []), ...(study.checkIns ?? [])].some((point) => point.upload)
  if (!fromFacts && !study.shadowedByFacts) return study
  const { shadowedByFacts: shadowed, ...rest } = study
  const graph =
    shadowed?.ratings && rest.graph
      ? { ...rest.graph, nodes: rest.graph.nodes.map((node) => (node.kind === "condition" && node.ratings ? withoutRatings(node) : node)) }
      : rest.graph
  return {
    ...rest,
    graph,
    pulses: shadowed?.pulses ?? rest.pulses,
    outcomes: [...(study.outcomes ?? []).filter((point) => !point.upload), ...(shadowed?.outcomes ?? [])],
    usage: [...(study.usage ?? []).filter((point) => !point.upload), ...(shadowed?.usage ?? [])],
    checkIns: [...(study.checkIns ?? []).filter((point) => !point.upload), ...(shadowed?.checkIns ?? [])].sort((a, b) => a.period.localeCompare(b.period)),
  }
}

function withoutRatings(node: ChainNode): ChainNode {
  const { ratings: _ratings, ...rest } = node
  return rest
}

/** One group's average for one check-in question in one week, from at least the privacy floor's people. */
interface TeamAverage {
  week: string
  teamId: string
  number: number
  mean: number
  n: number
}

/** A week before the week of go-live is a baseline. Any later week is a follow-up. */
function waveKind(study: Study, week: string): "baseline" | "followup" {
  return week < mondayOf(study.design.rolloutDate) ? "baseline" : "followup"
}

/**
 * Experience scores per wave and per group that gets it first or waits, pooled from group averages by their
 * reply counts. A reversed question is shown as 6 minus its average, so higher always reads as better.
 * A pooled score from fewer people than the privacy floor is hidden.
 */
function pulsesFromAnswers(study: Study, answers: TeamAverage[], counts: Map<string, CheckIn>): PulseWave[] {
  if (answers.length === 0) return []
  const arms = new Map(study.teams.map((team) => [team.id, (team.arm === "control" ? "control" : "treatment") as Arm]))
  const weeks = [...new Set(answers.map((answer) => answer.week))].sort()
  return weeks.map((week) => {
    const kind = waveKind(study, week)
    const scores: PulseScore[] = []
    const suppressed: SuppressedScore[] = []
    for (const item of PULSE_ITEMS) {
      const number = CHECKIN_QUESTIONS.find((question) => question.id === item.id)?.number
      for (const arm of ["treatment", "control"] as const) {
        const rows = answers.filter((answer) => answer.week === week && answer.number === number && arms.get(answer.teamId) === arm)
        const n = rows.reduce((sum, row) => sum + row.n, 0)
        if (n === 0) continue
        if (n < study.privacyFloor) {
          suppressed.push({ arm, construct: item.construct, n })
          continue
        }
        const raw = rows.reduce((sum, row) => sum + row.mean * row.n, 0) / n
        const mean = item.reverse ? 6 - raw : raw
        scores.push({ arm, construct: item.construct, mean: Math.round(mean * 100) / 100, n })
      }
    }
    const count = counts.get(week)
    return {
      id: `checkin-${week}`,
      kind,
      channel: "email" as const,
      sentAt: week,
      invited: count?.invited ?? 0,
      responses: count?.replies ?? 0,
      items: PULSE_ITEMS.map((item) => ({ ...item, text: fillTool(item.text, study.tool) })),
      scores,
      suppressed,
    }
  })
}

/** Manager support and time to learn, per group, from the latest follow-up that asked them. */
function ratingsFromAnswers(study: Study, answers: TeamAverage[]): Map<string, ConditionRating[]> {
  const out = new Map<string, ConditionRating[]>()
  for (const question of CHECKIN_QUESTIONS) {
    if (!question.conditionId) continue
    const rows = answers.filter((answer) => answer.number === question.number && waveKind(study, answer.week) === "followup")
    const latest = rows.reduce((max, row) => (row.week > max ? row.week : max), "")
    if (!latest) continue
    out.set(
      question.conditionId,
      rows.filter((row) => row.week === latest).map((row) => ({ teamId: row.teamId, mean: Math.round(row.mean * 100) / 100, n: row.n })),
    )
  }
  return out
}

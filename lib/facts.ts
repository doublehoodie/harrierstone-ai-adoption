import type { CheckIn, OutcomePoint, Study, UsagePoint } from "./types"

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
      const team = teams.get(fact.team.toLowerCase())
      if (!team) continue
      const entry = checkIns.get(fact.week) ?? { period: fact.week, invited: 0, replies: 0, upload: fact.uploadId }
      if (fact.metric === "checkin.invited") entry.invited += fact.value
      else if (fact.metric === "checkin.replies") entry.replies += fact.value
      else continue
      checkIns.set(fact.week, entry)
    }
  }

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
    },
    origin: { ...study.origin },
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
  return {
    ...rest,
    outcomes: [...(study.outcomes ?? []).filter((point) => !point.upload), ...(shadowed?.outcomes ?? [])],
    usage: [...(study.usage ?? []).filter((point) => !point.upload), ...(shadowed?.usage ?? [])],
    checkIns: [...(study.checkIns ?? []).filter((point) => !point.upload), ...(shadowed?.checkIns ?? [])].sort((a, b) => a.period.localeCompare(b.period)),
  }
}

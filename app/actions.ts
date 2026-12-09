"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { proposeArms } from "@/lib/analysis"
import { parseAgentCsv, parseOrgCsv, parseOutcomeCsv, parseSpendCsv, parseUsageCsv } from "@/lib/csv"
import { todayISO } from "@/lib/dates"
import { CONDITION_ITEMS, canvasEdges, connectFaces, link, refreshGraph, type CanvasFace, type ConditionId } from "@/lib/chain"
import { occupation } from "@/lib/ontology"
import { installOrg, roleFromTitle } from "@/lib/org"
import { requiredChecklistGaps } from "@/lib/checklist"
import { rolloutFinished, weekCounts } from "@/lib/progress"
import type { ActionResult } from "@/lib/result"
import { applyStarter, isStudyQuestion } from "@/lib/starters"
import { applyTemplateMetrics, blankStudy, slug } from "@/lib/study"
import { fileNextDay, fillBaseline, fillMeasurement, loadSampleOrg, writePulse } from "@/lib/synthetic"
import { askKestrel, GUEST_KESTREL_CAP, kestrelTokenCap, type KestrelMessage } from "@/lib/kestrel"
import { currentSession } from "@/lib/session"
import { gameplanReady, readGameplan, studyFromGameplan, type Gameplan } from "@/lib/kestrel-plan"
import { attachStreamBaseline, matchingStreamsForTeams } from "@/lib/always-on"
import { getStudy, getWorkspace, removeStudy, resetDemos, saveStudy, saveWorkspace } from "@/lib/store"
import { connectableSources } from "@/lib/connectors"
import { investmentTeamIds, normalizeWorkspace } from "@/lib/workspace"
import { templateMetric, toMetric } from "@/lib/templates"
import { SECTION_IDS, type Arm, type FunctionId, type InvestmentKind, type SectionId, type Study, type StudyDesign } from "@/lib/types"

const FUNCTIONS: FunctionId[] = ["hr", "engineering", "support", "sales", "finance", "marketing"]
const KINDS: InvestmentKind[] = ["seats", "agent", "training", "mixed"]

function refresh(id?: string) {
  revalidatePath("/")
  revalidatePath("/rollouts")
  revalidatePath("/baseline")
  if (!id) return
  revalidatePath(`/studies/${id}`, "layout")
  revalidatePath(`/notice/${id}`)
}

async function edit(id: string, change: (study: Study) => ActionResult | void): Promise<ActionResult> {
  const study = await getStudy(id)
  if (!study) return { ok: false, error: "That study is no longer here." }
  const result = change(study) ?? { ok: true }
  if (!result.ok) return result
  await saveStudy(study)
  refresh(id)
  return result
}

async function refuseGuest(): Promise<ActionResult | null> {
  const session = await currentSession()
  if (session?.role !== "guest") return null
  return { ok: false, error: "A guest visit cannot upload a file or connect a source." }
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim()
}

function asFunction(value: string): FunctionId | null {
  return FUNCTIONS.includes(value as FunctionId) ? (value as FunctionId) : null
}

function asKind(value: string): InvestmentKind | null {
  return KINDS.includes(value as InvestmentKind) ? (value as InvestmentKind) : null
}

export async function createStudy(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const name = text(formData, "name")
  const tool = text(formData, "tool")
  const population = text(formData, "population")
  const owner = text(formData, "owner")
  const summary = text(formData, "summary")
  const functionId = asFunction(text(formData, "functionId"))
  const investmentKind = asKind(text(formData, "investmentKind"))
  const rolloutDate = text(formData, "rolloutDate")
  if (!name || !tool || !population || !owner) {
    return { ok: false, error: "Study name, tool, who it covers, and the owner are required." }
  }
  if (!functionId || !investmentKind) return { ok: false, error: "Choose a function and an investment type." }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rolloutDate)) return { ok: false, error: "Choose a rollout date." }
  const questionRaw = text(formData, "question")
  if (!isStudyQuestion(questionRaw)) {
    return { ok: false, error: "Choose what this rollout is trying to learn." }
  }
  const workspace = await getWorkspace()
  const study = blankStudy({ company: workspace.company, name, functionId, investmentKind, tool, population, owner, summary, rolloutDate })
  study.privacyFloor = workspace.privacyFloor
  study.design.practicalEffectPct = workspace.practicalEffectPct / 100

  const portfolioInvestmentId = text(formData, "portfolioInvestmentId")
  const investment = portfolioInvestmentId
    ? workspace.investments.find((item) => item.id === portfolioInvestmentId) ?? null
    : null
  if (investment) {
    study.portfolioInvestmentId = investment.id
    study.owner = investment.owner || study.owner
    study.weeklyLoadedCost = investment.seats > 0 ? Math.round(investment.costAnnual / 52) : study.weeklyLoadedCost
    const ids = investmentTeamIds(investment)
    const roster = ids
      .map((id) => workspace.teams.find((team) => team.id === id))
      .filter((team): team is NonNullable<typeof team> => team != null)
    if (roster.length > 0) {
      const roles = new Map<string, Study["roles"][number]>()
      study.teams = roster.map((team) => {
        const title = team.roleTitle || team.name
        const roleId = `role-${slug(title)}`
        const role = roles.get(roleId) ?? {
          id: roleId,
          title,
          headcount: 0,
          onetCode: team.onetCode ?? null,
          onetTitle: null,
          confidence: team.onetCode ? 1 : 0,
          tasks: [],
          reviewed: Boolean(team.onetCode),
          autoMapped: Boolean(team.onetCode),
          overridden: false,
          mapSource: team.onetCode ? ("onet" as const) : null,
        }
        role.headcount += team.headcount
        roles.set(roleId, role)
        return {
          id: team.id,
          name: team.name,
          roleId,
          headcount: team.headcount,
          arm: investment.rolloutTeamIds.includes(team.id) ? ("treatment" as const) : ("control" as const),
        }
      })
      study.roles = [...roles.values()]
    }
  }

  applyStarter(study, questionRaw)

  if (investment) {
    const streams = matchingStreamsForTeams(
      workspace,
      investmentTeamIds(investment),
      study.primaryMetricId ? [study.primaryMetricId] : undefined,
    )
    const stream = streams[0]
    if (stream && study.primaryMetricId) {
      attachStreamBaseline(study, stream, study.primaryMetricId)
      refreshGraph(study)
    }
    investment.studyId = study.id
    await saveWorkspace(workspace)
  }

  await saveStudy(study)
  redirect(`/studies/${study.id}/canvas`)
}

export async function updateSetup(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    const name = text(formData, "name")
    const tool = text(formData, "tool")
    const population = text(formData, "population")
    const owner = text(formData, "owner")
    const summary = text(formData, "summary")
    const functionId = asFunction(text(formData, "functionId"))
    const investmentKind = asKind(text(formData, "investmentKind"))
    const rolloutDate = text(formData, "rolloutDate")
    const floor = Number(text(formData, "privacyFloor"))
    if (!name || !tool || !population || !owner || !functionId || !investmentKind) {
      return { ok: false, error: "Study name, tool, who it covers, owner, function, and investment type are required." }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rolloutDate)) return { ok: false, error: "Choose a rollout date." }
    if (!Number.isFinite(floor) || floor < 5) return { ok: false, error: "The privacy floor cannot be lower than 5." }
    if (study.design.locked && (rolloutDate !== study.design.rolloutDate || floor !== study.privacyFloor)) {
      return { ok: false, error: "Rollout date and the privacy floor are part of the locked design. Amend the design before changing them." }
    }
    if (functionId !== study.functionId) {
      if (study.metricsLocked) return { ok: false, error: "Metrics are locked. Amend the pre-registration before changing the function." }
      study.functionId = functionId
      applyTemplateMetrics(study)
    }
    study.name = name
    study.tool = tool
    study.population = population
    study.owner = owner
    study.summary = summary
    study.investmentKind = investmentKind
    study.design.rolloutDate = rolloutDate
    study.privacyFloor = Math.round(floor)
    const questionRaw = text(formData, "question")
    if (questionRaw && isStudyQuestion(questionRaw) && questionRaw !== study.question && !study.metricsLocked) {
      applyStarter(study, questionRaw)
    } else if (questionRaw && isStudyQuestion(questionRaw)) {
      study.question = questionRaw
    }
    if (!study.design.locked && study.useThreshold.origin === "harrierstone_default") {
      study.useThreshold.basis = investmentKind === "agent" ? "work_items" : "seats"
    }
    refreshGraph(study)
  })
}

export async function uploadOrg(studyId: string, csv: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const parsed = parseOrgCsv(csv)
  if (parsed.rows.length === 0) return { ok: false, error: parsed.errors[0] ?? "Nothing to import." }
  return await edit(studyId, (study) => {
    if (study.design.locked) {
      study.amendments.push({
        at: new Date().toISOString(),
        what: "design",
        note: "The org chart was replaced after the design was locked.",
      })
    }
    installOrg(study, parsed.rows, "upload")
    return { ok: true, warnings: ["This replaced the org chart and cleared stored outcomes.", ...parsed.warnings, ...parsed.errors] }
  })
}

export async function useSampleOrg(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) {
      study.amendments.push({
        at: new Date().toISOString(),
        what: "design",
        note: "A sample org replaced the roster after the design was locked.",
      })
    }
    loadSampleOrg(study)
    return { ok: true, warnings: ["Sample org loaded and previous outcome rows were cleared. Review every match under 75%."] }
  })
}

export async function acceptRole(studyId: string, roleId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const role = study.roles.find((item) => item.id === roleId)
    if (!role) return { ok: false, error: "That role is not in this study." }
    if (!role.onetCode) return { ok: false, error: `Choose the closest occupation for ${role.title} before accepting it.` }
    role.reviewed = true
  })
}

export async function acceptHighConfidence(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    let count = 0
    for (const role of study.roles) {
      if (role.autoMapped && role.onetCode && !role.reviewed) {
        role.reviewed = true
        count += 1
      }
    }
    if (count === 0) return { ok: false, error: "No high-confidence matches are waiting. The remaining titles need a human choice." }
  })
}

export async function setRoleMapping(studyId: string, roleId: string, code: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const role = study.roles.find((item) => item.id === roleId)
    const occ = occupation(code)
    if (!role || !occ) return { ok: false, error: "Choose an occupation from the list." }
    if (role.onetCode !== occ.code) {
      role.overridden = true
      role.autoMapped = false
      role.confidence = 1
    }
    role.onetCode = occ.code
    role.onetTitle = occ.title
    role.tasks = occ.tasks
    role.mapSource = occ.source
    role.reviewed = true
    refreshGraph(study)
  })
}

export async function toggleMetric(studyId: string, metricId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.metricsLocked) return { ok: false, error: "Metrics are locked." }
    const existing = study.metrics.find((metric) => metric.id === metricId)
    if (existing) {
      study.metrics = study.metrics.filter((metric) => metric.id !== metricId)
      if (study.primaryMetricId === metricId) study.primaryMetricId = study.metrics[0]?.id ?? null
      return
    }
    const found = templateMetric(metricId)
    if (!found) return { ok: false, error: "That metric is not in a template." }
    study.metrics.push(toMetric(found))
  })
}

export async function setPrimary(studyId: string, metricId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.metricsLocked) return { ok: false, error: "Metrics are locked." }
    if (!study.metrics.some((metric) => metric.id === metricId)) return { ok: false, error: "Add the metric before making it primary." }
    study.primaryMetricId = metricId
  })
}

export async function addCustomMetric(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    if (study.metricsLocked) return { ok: false, error: "Metrics are locked." }
    const name = text(formData, "name")
    const unit = text(formData, "unit")
    const description = text(formData, "description")
    const direction = text(formData, "direction")
    if (!name || !unit) return { ok: false, error: "A custom metric needs a name and a unit." }
    if (direction !== "higher_better" && direction !== "lower_better") return { ok: false, error: "Say whether higher or lower is better." }
    const metricId = `custom-${crypto.randomUUID().slice(0, 8)}`
    study.metrics.push({
      id: metricId,
      name,
      description: description || name,
      unit,
      direction,
      sourceHint: "Custom",
      custom: true,
      perPerson: false,
      costDenominator: false,
      costUnit: name.toLowerCase(),
    })
    study.primaryMetricId ??= metricId
  })
}

export async function lockMetrics(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.metrics.length === 0) return { ok: false, error: "Choose at least one metric." }
    if (!study.primaryMetricId || !study.metrics.some((metric) => metric.id === study.primaryMetricId)) {
      return { ok: false, error: "Choose a primary metric. The decision hangs on one outcome." }
    }
    study.metricsLocked = true
    study.registeredAt = new Date().toISOString()
  })
}

export async function amendStudy(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  const what = text(formData, "what")
  const note = text(formData, "note")
  if (what !== "metrics" && what !== "design") return { ok: false, error: "Unknown amendment." }
  if (note.length < 8) return { ok: false, error: "Write what changed and why. A blank note is how cherry-picking starts." }
  return await edit(id, (study) => {
    if (what === "metrics") study.metricsLocked = false
    if (what === "design") {
      study.design.locked = false
      study.design.retrospective = false
      study.useThreshold.confirmed = false
    }
    study.amendments.push({ at: new Date().toISOString(), what, note })
    refreshGraph(study)
    return { ok: true, warnings: ["This study is now exploratory. The estimate describes what is on file."] }
  })
}

function paused(study: Study): ActionResult | null {
  if (!study.pausedAt) return null
  return { ok: false, error: "Collection is paused. Resume it from the rollout settings." }
}

export async function uploadOutcomes(studyId: string, csv: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    const parsed = parseOutcomeCsv(csv, study)
    if (parsed.points.length === 0) return { ok: false, error: parsed.errors[0] ?? "No outcome rows were usable." }
    const map = new Map(study.outcomes.map((point) => [`${point.period}|${point.teamId}|${point.metricId}`, point]))
    for (const point of parsed.points) map.set(`${point.period}|${point.teamId}|${point.metricId}`, point)
    study.outcomes = [...map.values()]
    study.origin.outcomes = "upload"
    return { ok: true, warnings: [...parsed.warnings, ...parsed.errors] }
  })
}

export async function generateBaseline(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.metricsLocked) return { ok: false, error: "Lock the metrics before generating a baseline." }
    if (study.teams.length === 0) return { ok: false, error: "Import an org first." }
    fillBaseline(study)
    return { ok: true, warnings: ["Eight synthetic baseline weeks were added for the template metrics. Custom metrics are not filled."] }
  })
}

export async function launchPulse(studyId: string, channel: "email" | "slack"): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    if (study.teams.length === 0) return { ok: false, error: "Import an org before sending a pulse." }
    const kind = study.pulses.some((wave) => wave.kind === "baseline") ? "followup" : "baseline"
    writePulse(study, kind, todayISO(), 0.58, channel)
    return {
      ok: true,
      warnings: ["This wave is simulated. Response counts are not from a real send. Connect email or Slack before relying on them."],
    }
  })
}

export async function skipPulse(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    study.pulseSkipped = true
  })
}

export async function markNotice(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    study.noticePlanned = true
  })
}

export async function setArm(studyId: string, teamId: string, arm: Arm | "unassigned"): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The design is locked. Amend it before moving a team." }
    const team = study.teams.find((item) => item.id === teamId)
    if (!team) return { ok: false, error: "Unknown team." }
    if (arm !== "unassigned" && team.headcount < study.privacyFloor) {
      return { ok: false, error: `${team.name} is under ${study.privacyFloor}. Groups under ${study.privacyFloor} stay out of the results.` }
    }
    team.arm = arm
    refreshGraph(study)
  })
}

export async function applyProposal(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The design is locked." }
    if (study.teams.length === 0) return { ok: false, error: "Import an org first." }
    for (const row of proposeArms(study)) {
      const team = study.teams.find((item) => item.id === row.teamId)
      if (team) team.arm = row.arm
    }
    refreshGraph(study)
  })
}

export async function updateDesign(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: "The design is locked. Amend it before changing the comparison." }
    const type = text(formData, "type") as StudyDesign["type"]
    if (type !== "comparison" && type !== "staggered" && type !== "before_after") {
      return { ok: false, error: "Choose a comparison, a staggered rollout, or a before/after." }
    }
    const pct = Number(text(formData, "practicalEffectPct"))
    const weeks = Number(text(formData, "plannedPostWeeks"))
    if (!Number.isFinite(pct) || pct < 1 || pct > 80) return { ok: false, error: "The change that would matter has to be between 1% and 80% of baseline." }
    if (!Number.isFinite(weeks) || weeks < 4 || weeks > 52) return { ok: false, error: "Plan on 4 to 52 measurement weeks." }
    const second = text(formData, "secondWaveDate")
    study.design.type = type
    study.design.practicalEffectPct = pct / 100
    study.design.plannedPostWeeks = Math.round(weeks)
    study.design.expandIntoControl = formData.get("expandIntoControl") === "on"
    study.design.secondWaveDate = second && /^\d{4}-\d{2}-\d{2}$/.test(second) ? second : null
    if (type === "before_after") {
      for (const team of study.teams) {
        if (team.arm === "control") team.arm = "treatment"
      }
    }
    const sharePct = Number(text(formData, "useShare"))
    if (!Number.isFinite(sharePct) || sharePct <= 0 || sharePct > 100) {
      return { ok: false, error: "The use threshold has to be above 0% and no more than 100%." }
    }
    const reason = text(formData, "thresholdReason")
    if (Math.abs(sharePct - 50) > 20 && reason.length < 8) {
      return { ok: false, error: "Give a one-line reason when the use threshold differs from the HarrierStone default by more than 20 percentage points." }
    }
    study.useThreshold.share = sharePct / 100
    study.useThreshold.origin = sharePct === 50 ? "harrierstone_default" : "client"
    study.useThreshold.confirmed = formData.get("useConfirmed") === "on"
    refreshGraph(study)
    for (const use of study.graph.nodes.filter((node) => node.kind === "use")) {
      use.thresholdReason = Math.abs(sharePct - 50) > 20 ? reason : undefined
    }
  })
}

export async function renameChainNode(studyId: string, nodeId: string, title: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before renaming nodes." }
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const next = title.trim()
    if (next.length < 2) return { ok: false, error: "Give the node a short name." }
    node.title = next
    if (node.kind === "people" && node.teamId) {
      const team = study.teams.find((item) => item.id === node.teamId)
      if (team) team.name = next
    }
    if (node.kind === "outcome" && node.metricId) {
      const metric = study.metrics.find((item) => item.id === node.metricId)
      if (metric) {
        metric.name = next
        metric.description = metric.description || next
      }
    }
    if (node.kind === "investment") {
      study.tool = next
      node.tool = next
    }
  })
}

export async function updateChainEdge(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const id = text(formData, "id")
  const edgeId = text(formData, "edgeId")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before editing links." }
    if (!study.graph) refreshGraph(study)
    const edge = study.graph.edges.find((item) => item.id === edgeId)
    if (!edge) return { ok: false, error: "That link is not on the chain." }
    const rationale = text(formData, "rationale")
    const tasks = text(formData, "tasks")
    if (rationale.length > 0 && rationale.length < 8) {
      return { ok: false, error: "Write a short reason for the link, or leave it blank." }
    }
    edge.rationale = rationale || undefined
    edge.taskIds = tasks
      ? tasks
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 12)
      : undefined
  })
}

export async function setJoinsValueTotal(studyId: string, nodeId: string, joins: boolean): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before changing value." }
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId && item.kind === "value")
    if (!node) return { ok: false, error: "That value node is not on the canvas." }
    if (node.metricId === study.primaryMetricId) {
      return { ok: false, error: "The primary outcome's value always feeds the verdict. Mark other values as not overlapping to join a total." }
    }
    node.joinsValueTotal = joins
  })
}

export async function lockDesign(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.metricsLocked) return { ok: false, error: "Lock the metrics first." }
    if (!study.useThreshold.confirmed) {
      return { ok: false, error: "Confirm the use threshold before locking. The HarrierStone default is 50% until you change it." }
    }
    const floor = study.privacyFloor
    const treatment = study.teams.filter((team) => team.arm === "treatment").reduce((sum, team) => sum + team.headcount, 0)
    const control = study.teams.filter((team) => team.arm === "control").reduce((sum, team) => sum + team.headcount, 0)
    if (treatment < floor) return { ok: false, error: `The rollout group needs at least ${floor} people.` }
    if (study.design.type !== "before_after" && control < floor) {
      return { ok: false, error: `The comparison group needs at least ${floor} people. A before/after is allowed, and it cannot separate the rollout from other changes.` }
    }
    const weeks = weekCounts(study)
    if (weeks.pre < 4) return { ok: false, error: "Need at least four baseline weeks on the primary metric before locking." }
    if (study.design.type === "staggered" && study.design.secondWaveDate && study.design.secondWaveDate <= study.design.rolloutDate) {
      return { ok: false, error: "The later wave has to start after the first rollout." }
    }
    study.design.retrospective = weeks.post >= 2
    study.design.locked = true
    study.design.lockedAt = new Date().toISOString()
    refreshGraph(study)
    if (study.design.retrospective) {
      return { ok: true, warnings: ["Measurement data was already loaded, so this lock is retrospective. The estimate describes what is on file."] }
    }
  })
}

export async function uploadUsage(studyId: string, csv: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    const parsed = parseUsageCsv(csv, study)
    if (parsed.points.length === 0) return { ok: false, error: parsed.errors[0] ?? "No usage rows were usable." }
    study.usage = parsed.points
    study.origin.usage = "upload"
    return { ok: true, warnings: [...parsed.warnings, ...parsed.errors] }
  })
}

export async function uploadSpend(studyId: string, csv: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    const parsed = parseSpendCsv(csv, study)
    if (parsed.points.length === 0 && parsed.other === 0) return { ok: false, error: parsed.errors[0] ?? "No spend rows were usable." }
    for (const point of study.usage) {
      point.seatCost = 0
      point.tokenCost = 0
    }
    for (const point of parsed.points) {
      const found = study.usage.find((item) => item.period === point.period && item.teamId === point.teamId)
      if (found) {
        found.seatCost += point.seatCost
        found.tokenCost += point.tokenCost
      } else study.usage.push(point)
    }
    study.otherSpend = parsed.other
    study.origin.usage = "upload"
    return { ok: true, warnings: parsed.warnings }
  })
}

export async function uploadAgents(studyId: string, csv: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    const parsed = parseAgentCsv(csv, study)
    if (parsed.points.length === 0) return { ok: false, error: parsed.errors[0] ?? "No agent rows were usable." }
    study.agents = parsed.points
    study.origin.usage = "upload"
    return { ok: true, warnings: parsed.warnings }
  })
}

export async function generateMeasurement(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    if (!study.design.locked) return { ok: false, error: "Lock the design before generating the measurement window. Otherwise it is too easy to rebuild the chart." }
    if (!study.teams.some((team) => team.arm === "treatment")) return { ok: false, error: "Assign a rollout group first." }
    fillMeasurement(study)
    return { ok: true, warnings: ["Measurement weeks, usage, and a follow-up pulse were simulated for the template metrics."] }
  })
}

export async function setAssumptions(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    const weekly = Number(text(formData, "weeklyLoadedCost"))
    const other = Number(text(formData, "otherSpend") || "0")
    if (!Number.isFinite(weekly) || weekly <= 0) return { ok: false, error: "Loaded pay per person per week has to be a positive number." }
    if (!Number.isFinite(other) || other < 0) return { ok: false, error: "Other spend cannot be negative." }
    study.weeklyLoadedCost = weekly
    study.otherSpend = other
  })
}

export async function deleteStudy(studyId: string, phrase: string): Promise<void> {
  const study = await getStudy(studyId)
  if (!study || phrase !== study.name) return
  await removeStudy(studyId)
  refresh()
  redirect("/rollouts")
}

export async function resetDemoStudies(): Promise<ActionResult> {
  await resetDemos()
  refresh()
  return { ok: true }
}

function refreshSettings() {
  revalidatePath("/settings")
  revalidatePath("/", "layout")
}

export async function updateWorkspace(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const current = await getWorkspace()
  const next = normalizeWorkspace({
    ...current,
    company: text(formData, "company") || current.company,
    privacyFloor: Number(text(formData, "privacyFloor") || current.privacyFloor),
    practicalEffectPct: Number(text(formData, "practicalEffectPct") || current.practicalEffectPct),
  })
  await saveWorkspace(next)
  refreshSettings()
  return { ok: true }
}

export async function setConnection(sourceId: string, connected: boolean, address?: string): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const known = connectableSources().some((source) => source.id === sourceId)
  if (!known) return { ok: false, error: "That source is not available." }
  const workspace = await getWorkspace()
  workspace.connections[sourceId] = {
    connected,
    connectedAt: connected ? new Date().toISOString() : null,
    address: connected ? (address?.trim() || workspace.connections[sourceId]?.address || null) : null,
  }
  await saveWorkspace(workspace)
  refreshSettings()
  return { ok: true }
}

export async function setAllConnections(connected: boolean): Promise<ActionResult> {
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const workspace = await getWorkspace()
  const now = new Date().toISOString()
  for (const source of connectableSources()) {
    const previous = workspace.connections[source.id]
    workspace.connections[source.id] = {
      connected,
      connectedAt: connected ? (previous?.connectedAt ?? now) : null,
      address: connected ? (previous?.address ?? null) : null,
    }
  }
  await saveWorkspace(workspace)
  refreshSettings()
  return { ok: true }
}

export async function askKestrelAction(transcript: KestrelMessage[]): Promise<
  | { ok: true; reply: string; plan: Gameplan; tokensUsed: number; tokenCap: number }
  | { ok: false; error: string; tokensUsed: number; tokenCap: number }
> {
  const session = await currentSession()
  const workspace = await getWorkspace()
  const cap = session?.role === "guest" ? GUEST_KESTREL_CAP : kestrelTokenCap()
  const result = await askKestrel(transcript, workspace.kestrelTokensUsed, cap)
  if (result.spent > 0) {
    workspace.kestrelTokensUsed += result.spent
    await saveWorkspace(workspace)
    refresh()
  }
  const tokensUsed = workspace.kestrelTokensUsed
  if ("error" in result) return { ok: false, error: result.error, tokensUsed, tokenCap: cap }
  return { ...result.turn, tokensUsed, tokenCap: cap }
}

export async function confirmKestrel(plan: Gameplan): Promise<ActionResult> {
  const checked = readGameplan(plan)
  if ("error" in checked) return { ok: false, error: checked.error }
  if (!gameplanReady(checked.plan)) return { ok: false, error: checked.plan.questions[0] ?? "The plan still has an open question." }
  const workspace = await getWorkspace()
  const study = studyFromGameplan(checked.plan, workspace.company, workspace.privacyFloor, workspace.practicalEffectPct)
  await saveStudy(study)
  refresh(study.id)
  redirect(`/studies/${study.id}`)
}

function sectionRecord(study: Study): NonNullable<Study["sections"]> {
  if (!study.sections) {
    study.sections = study.demo ? Object.fromEntries(SECTION_IDS.map((id) => [id, "done"])) : {}
  }
  return study.sections
}

export async function saveSection(studyId: string, section: SectionId): Promise<ActionResult> {
  if (!SECTION_IDS.includes(section)) return { ok: false, error: "Unknown section." }
  return await edit(studyId, (study) => {
    sectionRecord(study)[section] = "saved"
  })
}

export async function markSectionDone(studyId: string, section: SectionId): Promise<ActionResult> {
  if (!SECTION_IDS.includes(section)) return { ok: false, error: "Unknown section." }
  return await edit(studyId, (study) => {
    sectionRecord(study)[section] = "done"
  })
}

export async function setCondition(studyId: string, conditionId: string, met: "yes" | "no" | "unset"): Promise<ActionResult> {
  const allowed = new Set(CONDITION_ITEMS.map((item) => item.id))
  if (!allowed.has(conditionId as ConditionId)) return { ok: false, error: "Unknown condition." }
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before changing conditions." }
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.kind === "condition" && item.conditionId === conditionId)
    if (!node) return { ok: false, error: "That condition is not on the chain." }
    node.met = met === "yes" ? true : met === "no" ? false : null
  })
}

export async function connectChain(studyId: string, fromId: string, toId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before changing links." }
    if (!study.graph) refreshGraph(study)
    const connected = connectFaces(study.graph, fromId, toId)
    if ("error" in connected) {
      const fallback = link(study.graph, fromId, toId)
      if ("error" in fallback) return { ok: false, error: fallback.error }
    }
  })
}

export async function disconnectChain(studyId: string, edgeId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before changing links." }
    if (!study.graph) refreshGraph(study)
    const face = canvasEdges(study.graph).find((edge) => edge.id === edgeId)
    const remove = new Set(face?.underlying ?? [edgeId])
    study.graph.edges = study.graph.edges.filter((item) => !remove.has(item.id))
  })
}

export async function moveChainNode(studyId: string, nodeId: string, x: number, y: number): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    node.x = x
    node.y = y
  })
}

export async function addCanvasNode(studyId: string, face: CanvasFace, x: number, y: number): Promise<ActionResult & { nodeId?: string }> {
  const result = await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before adding nodes." }
    if (!study.graph) refreshGraph(study)

    if (face === "start") {
      const node = study.graph.nodes.find((item) => item.kind === "investment")
      if (!node) return { ok: false, error: "Start is missing from the chain." }
      node.x = x
      node.y = y
      return { ok: true, nodeId: node.id }
    }

    if (face === "results") {
      const node = study.graph.nodes.find((item) => item.kind === "value")
      if (!node) return { ok: false, error: "Results is missing from the chain." }
      node.x = x
      node.y = y
      return { ok: true, nodeId: node.id }
    }

    if (face === "people") {
      const index = study.teams.length + 1
      const title = `New group ${index}`
      const roleId = `role-${slug(title)}-${crypto.randomUUID().slice(0, 4)}`
      const teamId = `team-${slug(title)}-${crypto.randomUUID().slice(0, 4)}`
      const role = roleFromTitle(roleId, "Software Developer")
      role.headcount = study.privacyFloor
      role.title = title
      study.roles.push(role)
      study.teams.push({ id: teamId, name: title, roleId, headcount: study.privacyFloor, arm: "unassigned" })
      refreshGraph(study)
      const node = study.graph.nodes.find((item) => item.teamId === teamId)
      if (node) {
        node.x = x
        node.y = y
        return { ok: true, nodeId: node.id }
      }
      return { ok: true, nodeId: `people-${teamId}` }
    }

    if (face === "metrics") {
      if (study.metricsLocked) return { ok: false, error: "Metrics are locked." }
      const metricId = `custom-${crypto.randomUUID().slice(0, 8)}`
      const name = `Custom metric ${study.metrics.length + 1}`
      study.metrics.push({
        id: metricId,
        name,
        description: name,
        unit: "count",
        direction: "higher_better",
        sourceHint: "Custom",
        custom: true,
        perPerson: false,
        costDenominator: false,
        costUnit: name.toLowerCase(),
      })
      study.primaryMetricId ??= metricId
      refreshGraph(study)
      const node = study.graph.nodes.find((item) => item.metricId === metricId)
      if (node) {
        node.x = x
        node.y = y
        return { ok: true, nodeId: node.id }
      }
      return { ok: true, nodeId: `outcome-${metricId}` }
    }

    return { ok: false, error: "Unknown canvas step." }
  })
  return result as ActionResult & { nodeId?: string }
}

export async function removeCanvasNode(studyId: string, nodeId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before removing nodes." }
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    if (node.kind === "investment" || node.kind === "value") {
      return { ok: false, error: "Start and Results stay on the canvas. Edit them instead of deleting." }
    }
    if (node.kind === "people" && node.teamId) {
      const team = study.teams.find((item) => item.id === node.teamId)
      study.teams = study.teams.filter((item) => item.id !== node.teamId)
      if (team) {
        const roleStillUsed = study.teams.some((item) => item.roleId === team.roleId)
        if (!roleStillUsed) study.roles = study.roles.filter((item) => item.id !== team.roleId)
      }
      refreshGraph(study)
      return
    }
    if (node.kind === "outcome" && node.metricId) {
      if (study.metricsLocked) return { ok: false, error: "Metrics are locked." }
      if (study.metrics.length <= 1) return { ok: false, error: "Keep at least one metric on the canvas." }
      study.metrics = study.metrics.filter((item) => item.id !== node.metricId)
      if (study.primaryMetricId === node.metricId) study.primaryMetricId = study.metrics[0]?.id ?? null
      refreshGraph(study)
      return
    }
    return { ok: false, error: "That node cannot be removed from the canvas." }
  })
}

export async function setValueConversion(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  const kind = text(formData, "kind")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: "The chain is locked. Amend the design before changing value." }
    if (!study.graph) refreshGraph(study)
    const metricId = text(formData, "metricId") || study.primaryMetricId
    const value =
      study.graph.nodes.find((item) => item.kind === "value" && item.metricId === metricId) ??
      study.graph.nodes.find((item) => item.kind === "value")
    if (!value) return { ok: false, error: "Value is missing from the chain." }
    if (kind === "none") {
      value.conversion = { kind: "none" }
      value.title = "Not converted to money"
      return
    }
    if (kind === "dollars") {
      value.conversion = { kind: "dollars" }
      value.title = "Already in dollars"
      return
    }
    if (kind === "rate") {
      const amount = Number(text(formData, "amount"))
      const unit = text(formData, "unit") || "hour"
      const source = text(formData, "source")
      const owner = text(formData, "owner")
      const date = text(formData, "date") || todayISO()
      if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter a positive rate. HarrierStone never invents one." }
      if (!source || !owner) return { ok: false, error: "A rate needs a source and an owner." }
      value.conversion = {
        kind: "rate",
        amount,
        unit,
        source,
        date,
        owner,
        isDefault: false,
        overrides: value.conversion?.kind === "rate" ? value.conversion.overrides : [],
      }
      value.title = `$${amount} per ${unit}`
      return
    }
    return { ok: false, error: "Unknown value conversion." }
  })
}

export async function lockAndGoLive(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const gaps = requiredChecklistGaps(study)
    if (gaps.length > 0) return { ok: false, error: gaps[0] }
    if (!study.design.locked) {
      study.design.locked = true
      study.design.lockedAt = new Date().toISOString()
      study.design.retrospective = weekCounts(study).post >= 2
    }
    if (!study.wentLiveAt) study.wentLiveAt = new Date().toISOString()
    study.pausedAt = null
  })
}

export async function goLive(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (rolloutFinished(study)) return { ok: false, error: "This rollout has ended." }
    if (!study.graph) refreshGraph(study)
    const gaps = requiredChecklistGaps(study)
    if (gaps.length > 0) return { ok: false, error: gaps[0] }
    if (!study.wentLiveAt) study.wentLiveAt = new Date().toISOString()
    study.pausedAt = null
  })
}

export async function setBaselinePlan(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: "The design is locked. Amend it before changing the baseline plan." }
    const mode = text(formData, "baselineMode")
    if (mode !== "past" && mode !== "forward") return { ok: false, error: "Say whether past weeks are on file, or capture the baseline forward." }
    const weeks = Number(text(formData, "plannedBaselineWeeks"))
    if (!Number.isFinite(weeks) || weeks < 2 || weeks > 26) {
      return { ok: false, error: "Plan on 2 to 26 baseline weeks. Four is the usual default." }
    }
    study.design.baselineMode = mode
    study.design.plannedBaselineWeeks = Math.round(weeks)
  })
}

export async function pauseRollout(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (rolloutFinished(study)) return { ok: false, error: "This rollout has ended." }
    if (!study.wentLiveAt && !study.openWeek) return { ok: false, error: "Send the rollout live before pausing it." }
    study.pausedAt = new Date().toISOString()
  })
}

export async function resumeRollout(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    study.pausedAt = null
  })
}

export async function receiveNextDay(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    if (!study.openWeek) return { ok: false, error: "This rollout is not waiting on another file." }
    return { ok: true, warnings: [fileNextDay(study)] }
  })
}

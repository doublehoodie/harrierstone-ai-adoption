"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { proposeArms } from "@/lib/analysis"
import { parseAgentCsv, parseOrgCsv, parseOutcomeCsv, parseSpendCsv, parseUsageCsv } from "@/lib/csv"
import { todayISO } from "@/lib/dates"
import {
  CONDITION_ITEMS,
  applyConditionMark,
  forgetUnlink,
  link,
  linkEnds,
  placeWaitsUnderFirst,
  refreshGraph,
  rememberUnlink,
  stackGroupMembers,
  tidyCanvasLayout,
  type ConditionId,
} from "@/lib/chain"
import { occupation } from "@/lib/ontology"
import { installOrg } from "@/lib/org"
import { requiredChecklistGaps } from "@/lib/checklist"
import { applyGoLive, buildFollowUp, endStudyEarly, lockedDesignError, markAddedOutcome, rateAddedLine, recordPostLiveChange } from "@/lib/lifecycle"
import { rolloutFinished } from "@/lib/progress"
import type { ActionResult } from "@/lib/result"
import { addAgentNode, addNamedTeam, addOutcomeChoice, alignNodes, addGroup, duplicateSelection, groupBounds, mergePeople, moveTeamToArm, openGroup, placeInGroup, removeGroup, setOptionalBlock, splitGroup, splitPeople, type CanvasSnapshot } from "@/lib/canvas-edit"
import { applyChainTemplate, applySavedTemplate, baseTemplateForCategory, chainTemplate, serializeTemplate } from "@/lib/chain-templates"
import { applyStarter, isStudyQuestion } from "@/lib/starters"
import { studyStatus } from "@/lib/status"
import { applyTemplateMetrics, blankStudy, slug } from "@/lib/study"
import { fileNextDay, fillBaseline, fillMeasurement, loadSampleOrg, writePulse } from "@/lib/synthetic"
import { askKestrel, GUEST_KESTREL_CAP, kestrelTokenCap, type KestrelMessage } from "@/lib/kestrel"
import { currentSession } from "@/lib/session"
import { gameplanReady, readGameplan, studyFromGameplan, type Gameplan } from "@/lib/kestrel-plan"
import { attachStreamBaseline, matchingStreamsForTeams } from "@/lib/always-on"
import { addAssistantTokens, getStudy, getWorkspace, isReadOnlySample, removeStudy, resetDemos, SAMPLE_READ_ONLY, saveStudy, saveWorkspace, setSampleView, viewingSample } from "@/lib/store"
import { connectableSources, sourceAdapter } from "@/lib/connectors"
import { applyContractRenewal, attachCostSource, contractAnnual, dealRevenue, defaultRate, ticketCost, upsertCostLine, validEmail } from "@/lib/cost-value"
import { connectSpec, sourceFromChoice, sourceOptionLabel } from "@/lib/node-source"
import { fillConnection, investmentTeamIds, normalizeWorkspace, type Connection } from "@/lib/workspace"
import { templateMetric, toMetric } from "@/lib/templates"
import { SECTION_IDS, type Arm, type FunctionId, type InvestmentKind, type Metric, type SectionId, type Study, type StudyDesign } from "@/lib/types"

const FUNCTIONS: FunctionId[] = ["hr", "engineering", "support", "sales", "finance", "marketing", "it", "legal", "procurement"]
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
  if (await isReadOnlySample(study)) return { ok: false, error: SAMPLE_READ_ONLY }
  const result = change(study) ?? { ok: true }
  if (!result.ok) return result
  await saveStudy(study)
  refresh(id)
  return result
}

/** The Sample company is read-only. Writing actions return this instead of saving. */
async function refuseSample(): Promise<ActionResult | null> {
  return (await viewingSample()) ? { ok: false, error: SAMPLE_READ_ONLY } : null
}

async function refuseGuest(): Promise<ActionResult | null> {
  const session = await currentSession()
  if (session?.role !== "guest") return null
  return { ok: false, error: "A guest visit cannot upload a file or connect a source." }
}

function dropUnusedRoles(study: Study, team: Study["teams"][number]): void {
  const removed = new Set((team.roles ?? [{ roleId: team.roleId }]).map((slot) => slot.roleId))
  const still = new Set(study.teams.flatMap((item) => (item.roles ?? [{ roleId: item.roleId }]).map((slot) => slot.roleId)))
  study.roles = study.roles.filter((role) => !removed.has(role.id) || still.has(role.id))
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
  const sample = await refuseSample()
  if (sample) return sample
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
          roles: [{ roleId, headcount: team.headcount }],
          headcount: team.headcount,
          arm: investment.rolloutTeamIds.includes(team.id) ? ("treatment" as const) : ("control" as const),
        }
      })
      study.roles = [...roles.values()]
    }
  }

  const templateId = text(formData, "templateId")
  const customTemplate = workspace.customTemplates.find((item) => item.id === templateId)
  const builtin = chainTemplate(templateId) ?? (customTemplate ? chainTemplate(customTemplate.baseId) : undefined)
  const savedTemplate = workspace.templates.find((item) => item.id === templateId)
  const chosenFunction = functionId ?? builtin?.functionId ?? study.functionId
  if (builtin) {
    applyChainTemplate(study, builtin, {
      keepTeams: study.teams.length > 0,
      functionId: chosenFunction,
      tool,
      connections: workspace.connections,
      orgTeams: workspace.teams.filter((team) => team.functionId === chosenFunction),
    })
  } else if (savedTemplate) {
    applySavedTemplate(study, savedTemplate, { keepTeams: study.teams.length > 0 })
  } else {
    applyStarter(study, questionRaw)
  }

  if (study.primaryMetricId) {
    const streams = matchingStreamsForTeams(
      workspace,
      study.teams.map((team) => team.id),
      [study.primaryMetricId],
    )
    const stream = streams[0]
    if (stream) {
      attachStreamBaseline(study, stream, study.primaryMetricId)
      refreshGraph(study)
    }
  }
  if (investment) {
    investment.studyId = study.id
    await saveWorkspace(workspace)
  }

  await saveStudy(study)
  redirect(`/studies/${study.id}/canvas`)
}

export async function addTemplateCategory(name: string): Promise<ActionResult & { id?: string }> {
  const sample = await refuseSample()
  if (sample) return sample
  const label = name.trim().slice(0, 40)
  if (label.length < 2) return { ok: false, error: "Name the category." }
  const workspace = await getWorkspace()
  const id = `cat-${crypto.randomUUID().slice(0, 8)}`
  workspace.templateCategories = [...workspace.templateCategories, { id, label }]
  await saveWorkspace(workspace)
  revalidatePath("/studies/new")
  return { ok: true, id }
}

const TEMPLATE_TABS = ["most-used", "saved", "assistants", "coding", "agents", "writing", "analysis", "training"]

function templateTabOk(workspace: { templateCategories: { id: string }[] }, category: string): boolean {
  return TEMPLATE_TABS.includes(category) || workspace.templateCategories.some((item) => item.id === category)
}

/** Open a canvas in this tab. The template is saved only after the chain is designed. */
export async function startTemplateDraft(category: string): Promise<ActionResult & { studyId?: string }> {
  const sample = await refuseSample()
  if (sample) return sample
  const workspace = await getWorkspace()
  if (!templateTabOk(workspace, category)) return { ok: false, error: "Pick a category." }
  const base = chainTemplate(baseTemplateForCategory(category))
  if (!base) return { ok: false, error: "That category has no rollout to start from." }
  const functionId = base.functionId ?? "engineering"
  const tool = base.tools?.[0]?.name ?? "New tool"
  const study = blankStudy({
    company: workspace.company,
    name: "New template",
    functionId,
    investmentKind: base.investmentKind,
    tool,
    population: "The people in this rollout",
    owner: "Study owner",
  })
  study.templateCategory = category
  applyChainTemplate(study, base, {
    functionId,
    tool,
    connections: workspace.connections,
    orgTeams: workspace.teams.filter((team) => team.functionId === functionId),
  })
  await saveStudy(study)
  revalidatePath("/studies/new")
  return { ok: true, studyId: study.id }
}

export async function renameTemplate(id: string, name: string): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const label = name.trim().slice(0, 60)
  if (label.length < 2) return { ok: false, error: "Name the template." }
  const workspace = await getWorkspace()
  const saved = workspace.templates.find((item) => item.id === id)
  const custom = workspace.customTemplates.find((item) => item.id === id)
  const builtin = chainTemplate(id)
  if (saved) saved.name = label
  else if (custom) custom.name = label
  else if (builtin) workspace.templateLabels = { ...workspace.templateLabels, [id]: label }
  else return { ok: false, error: "That template is no longer here." }
  await saveWorkspace(workspace)
  revalidatePath("/studies/new")
  return { ok: true }
}

export async function updateSetup(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    if (functionId !== study.functionId) {
      if (study.metricsLocked) return { ok: false, error: lockedDesignError() }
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
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    installOrg(study, parsed.rows, "upload")
    return { ok: true, warnings: ["This replaced the org chart and cleared stored outcomes.", ...parsed.warnings, ...parsed.errors] }
  })
}

export async function useSampleOrg(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    const existing = study.metrics.find((metric) => metric.id === metricId)
    if (existing) {
      if (study.metricsLocked && !existing.addedAfterGoLive) return { ok: false, error: lockedDesignError() }
      study.metrics = study.metrics.filter((metric) => metric.id !== metricId)
      if (study.primaryMetricId === metricId) study.primaryMetricId = study.metrics.find((metric) => !metric.addedAfterGoLive)?.id ?? null
      refreshGraph(study)
      return
    }
    const found = templateMetric(metricId)
    if (!found) return { ok: false, error: "That metric is not in a template." }
    const metric = toMetric(found)
    if (study.metricsLocked) markAddedOutcome(metric, study)
    else study.primaryMetricId ??= metric.id
    study.metrics.push(metric)
    refreshGraph(study)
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
    const name = text(formData, "name")
    const unit = text(formData, "unit")
    const description = text(formData, "description")
    const direction = text(formData, "direction")
    if (!name || !unit) return { ok: false, error: "A custom metric needs a name and a unit." }
    if (direction !== "higher_better" && direction !== "lower_better") return { ok: false, error: "Say whether higher or lower is better." }
    const metricId = `custom-${crypto.randomUUID().slice(0, 8)}`
    const metric: Metric = {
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
    }
    if (study.metricsLocked) markAddedOutcome(metric, study)
    else study.primaryMetricId ??= metricId
    study.metrics.push(metric)
    refreshGraph(study)
  })
}

export async function lockMetrics(_studyId: string): Promise<ActionResult> {
  return { ok: false, error: "Lock and go live is the only lock." }
}

export async function amendStudy(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  return { ok: false, error: "The design locks at go-live and does not unlock." }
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
    recordPostLiveChange(study, "Outcomes uploaded")
    return { ok: true, warnings: [...parsed.warnings, ...parsed.errors] }
  })
}

export async function generateBaseline(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.teams.length === 0) return { ok: false, error: "Import an org first." }
    fillBaseline(study)
    recordPostLiveChange(study, "Baseline weeks filled")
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
    recordPostLiveChange(study, "Employee check-in sent")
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
    if (!study.graph) refreshGraph(study)
    const experience = study.graph.nodes.find((node) => node.kind === "experience")
    if (experience) experience.noticeSentAt = todayISO()
    recordPostLiveChange(study, "Employee notice marked sent")
  })
}

export async function setCustomRole(studyId: string, roleId: string, name: string, tasks: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const role = study.roles.find((item) => item.id === roleId)
    if (!role) return { ok: false, error: "That role is not in this study." }
    const title = name.trim()
    if (title.length < 2) return { ok: false, error: "Name the role." }
    const lines = tasks.split("\n").map((line) => line.trim()).filter(Boolean)
    if (lines.length === 0) return { ok: false, error: "List the tasks for this role." }
    role.title = title
    role.custom = true
    role.onetCode = null
    role.onetTitle = null
    role.mapSource = null
    role.confidence = 0
    role.autoMapped = false
    role.overridden = true
    role.reviewed = true
    role.tasks = lines.map((line) => ({ name: line, exposure: "low" as const }))
    refreshGraph(study)
  })
}

export async function setArm(studyId: string, teamId: string, arm: Arm | "unassigned"): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const next = title.trim()
    if (next.length < 2) return { ok: false, error: "Give the node a short name." }
    if (next !== node.title) recordPostLiveChange(study, `Renamed ${node.title} to ${next}`)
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
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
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
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId && item.kind === "value")
    if (!node) return { ok: false, error: "That value node is not on the canvas." }
    if (node.metricId === study.primaryMetricId) {
      return { ok: false, error: "The primary outcome's value always feeds the decision. Mark other values as not overlapping to join a total." }
    }
    node.joinsValueTotal = joins
  })
}

export async function lockDesign(_studyId: string): Promise<ActionResult> {
  return { ok: false, error: "Lock and go live is the only lock." }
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
    recordPostLiveChange(study, "Usage uploaded")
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
    recordPostLiveChange(study, "Spend uploaded")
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
    recordPostLiveChange(study, "Agent usage uploaded")
    return { ok: true, warnings: parsed.warnings }
  })
}

export async function generateMeasurement(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const held = paused(study)
    if (held) return held
    if (!study.design.locked) return { ok: false, error: "Lock the design before generating the measurement window. Otherwise it is too easy to rebuild the chart." }
    if (!study.teams.some((team) => team.arm === "treatment")) return { ok: false, error: "Assign a group that gets it first." }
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

export async function deleteStudy(studyId: string, phrase: string): Promise<ActionResult> {
  const refused = await refuseSample()
  if (refused) return refused
  const study = await getStudy(studyId)
  if (!study) return { ok: false, error: "That study is not in your company." }
  if (await isReadOnlySample(study)) return { ok: false, error: SAMPLE_READ_ONLY }
  if (phrase.trim() !== study.name.trim()) return { ok: false, error: `Type ${study.name} to confirm.` }
  await removeStudy(studyId)
  refresh()
  redirect("/rollouts")
}

export async function resetDemoStudies(): Promise<ActionResult> {
  const session = await currentSession()
  if (session?.role !== "founder") return { ok: false, error: "Only a founder can reset sample data." }
  await resetDemos()
  refresh()
  revalidatePath("/settings")
  return { ok: true }
}

/** A founder switches between their own company and the read-only Sample company. */
export async function viewSampleData(sample: boolean): Promise<ActionResult> {
  const session = await currentSession()
  if (session?.role !== "founder") return { ok: false, error: "Only a founder can switch companies." }
  await setSampleView(sample)
  revalidatePath("/", "layout")
  return { ok: true }
}

function refreshSettings() {
  revalidatePath("/settings")
  revalidatePath("/", "layout")
}

export async function updateWorkspace(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const current = await getWorkspace()
  const next = normalizeWorkspace({
    ...current,
    company: text(formData, "company") || current.company,
    privacyFloor: Number(text(formData, "privacyFloor") || current.privacyFloor),
    practicalEffectPct: Number(text(formData, "practicalEffectPct") || current.practicalEffectPct),
    timeZone: text(formData, "timeZone") || current.timeZone,
  })
  await saveWorkspace(next)
  refreshSettings()
  return { ok: true }
}

export interface ConnectFields {
  account?: string
  credential?: string
  target?: string
  pricePerSeatMonth?: string
  seats?: string
  startDate?: string
  renewalDate?: string
  fileName?: string
  warehouseAccount?: string
  warehouseRole?: string
  warehouseTable?: string
}

export async function connectNodeSource(studyId: string, nodeId: string, adapterId: string, fields: ConnectFields = {}): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const source = sourceAdapter(adapterId)
  if (!source) return { ok: false, error: "That source is not available." }
  const spec = connectSpec(adapterId)
  const account = fields.account?.trim() ?? ""
  const credential = fields.credential?.trim() ?? ""
  const target = fields.target?.trim() ?? ""
  let address = account
  let contract: Connection["contract"] = null
  let warehouse: Connection["warehouse"] = null
  let licenseAnnual: number | undefined
  if (source.method === "sign-in") {
    address = `Signed in with ${source.provider ?? source.name}`
  } else if (source.method === "admin-key") {
    if (credential.length < 8) return { ok: false, error: "Enter the key for this account." }
    address = account || source.name
  } else if (source.method === "contract") {
    const price = Number(fields.pricePerSeatMonth)
    const seats = Number(fields.seats)
    const startDate = fields.startDate?.trim() ?? ""
    const renewalDate = fields.renewalDate?.trim() ?? ""
    if (!Number.isFinite(price) || price <= 0) return { ok: false, error: "Enter the price per seat per month." }
    if (!Number.isFinite(seats) || seats <= 0) return { ok: false, error: "Enter the number of seats." }
    if (!startDate || !renewalDate) return { ok: false, error: "Enter the start date and the renewal date." }
    licenseAnnual = contractAnnual(price, seats)
    address = `${Math.round(seats)} seats`
    contract = {
      pricePerSeatMonth: price,
      seats: Math.round(seats),
      startDate,
      renewalDate,
      fileName: fields.fileName?.trim() || null,
    }
  } else if (source.method === "warehouse") {
    const warehouseAccount = fields.warehouseAccount?.trim() ?? ""
    const role = fields.warehouseRole?.trim() ?? ""
    const table = fields.warehouseTable?.trim() ?? ""
    if (!warehouseAccount || !role || !table) return { ok: false, error: "Enter the account, the read-only role, and the table." }
    address = warehouseAccount
    warehouse = { account: warehouseAccount, role, table }
  } else if (source.method === "file") {
    address = "CSV"
  } else if (spec.targetLabel && !target) {
    return { ok: false, error: `Enter the ${spec.targetLabel.toLowerCase()}.` }
  }
  const workspace = await getWorkspace()
  const previous = workspace.connections[adapterId]
  workspace.connections[adapterId] = fillConnection({
    connected: true,
    connectedAt: previous?.connectedAt ?? new Date().toISOString(),
    address,
    waitingFor: null,
    waitingEmail: null,
    contract,
    warehouse,
  })
  const saved = await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const prior = node.source
    if (source.method === "file") {
      node.source = { adapterId, csv: true, alsoAdapterId: prior?.alsoAdapterId, alsoConnectionId: prior?.alsoConnectionId }
    } else if (prior?.alsoAdapterId === adapterId && prior.adapterId !== adapterId) {
      node.source = { ...prior, alsoConnectionId: adapterId, waitingFor: undefined }
    } else {
      const next = sourceFromChoice(adapterId, target)
      if (next && prior?.alsoAdapterId) {
        next.alsoAdapterId = prior.alsoAdapterId
        next.alsoConnectionId = prior.alsoConnectionId
      }
      if (next) next.waitingFor = undefined
      node.source = next ?? undefined
    }
    const investment = node.kind === "investment" ? node : study.graph.nodes.find((item) => item.kind === "investment")
    if (investment && licenseAnnual != null) attachCostSource(investment, adapterId, licenseAnnual)
    else if (investment) attachCostSource(investment, adapterId)
    if (contract) applyContractRenewal(workspace, study, contract.renewalDate, licenseAnnual ?? 0, contract.seats)
    recordPostLiveChange(study, `Source on ${node.title} set to ${sourceOptionLabel(adapterId)}`)
  })
  await saveWorkspace(workspace)
  refreshSettings()
  return saved
}

/** Demo: record the request. The block shows Waiting for the admin's name. */
export async function askSomeoneToConnect(studyId: string, nodeId: string, adapterId: string, name: string, email: string): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const source = sourceAdapter(adapterId)
  if (!source) return { ok: false, error: "That source is not available." }
  const person = name.trim()
  if (person.length < 2) return { ok: false, error: "Name the admin." }
  if (!validEmail(email)) return { ok: false, error: "Enter the admin's email." }
  const workspace = await getWorkspace()
  const previous = workspace.connections[adapterId]
  workspace.connections[adapterId] = fillConnection({
    connected: false,
    connectedAt: previous?.connectedAt ?? null,
    address: previous?.address ?? null,
    waitingFor: person,
    waitingEmail: email.trim(),
    contract: previous?.contract ?? null,
    warehouse: previous?.warehouse ?? null,
  })
  await saveWorkspace(workspace)
  refreshSettings()
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const prior = node.source
    node.source = {
      adapterId,
      waitingFor: person,
      alsoAdapterId: prior?.alsoAdapterId,
      alsoConnectionId: prior?.alsoConnectionId,
    }
    recordPostLiveChange(study, `Asked ${person} to connect ${sourceOptionLabel(adapterId)}`)
  })
}

export async function setConnection(sourceId: string, connected: boolean, address?: string): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const known = connectableSources().some((source) => source.id === sourceId)
  if (!known) return { ok: false, error: "That source is not available." }
  const workspace = await getWorkspace()
  const previous = workspace.connections[sourceId]
  workspace.connections[sourceId] = fillConnection({
    connected,
    connectedAt: connected ? new Date().toISOString() : null,
    address: connected ? (address?.trim() || previous?.address || null) : null,
    waitingFor: connected ? null : (previous?.waitingFor ?? null),
    waitingEmail: connected ? null : (previous?.waitingEmail ?? null),
    contract: previous?.contract ?? null,
    warehouse: previous?.warehouse ?? null,
  })
  await saveWorkspace(workspace)
  refreshSettings()
  return { ok: true }
}

export async function setAllConnections(connected: boolean): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const workspace = await getWorkspace()
  const now = new Date().toISOString()
  for (const source of connectableSources()) {
    const previous = workspace.connections[source.id]
    workspace.connections[source.id] = fillConnection({
      connected,
      connectedAt: connected ? (previous?.connectedAt ?? now) : null,
      address: connected ? (previous?.address ?? null) : null,
      waitingFor: connected ? null : (previous?.waitingFor ?? null),
      waitingEmail: connected ? null : (previous?.waitingEmail ?? null),
      contract: previous?.contract ?? null,
      warehouse: previous?.warehouse ?? null,
    })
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
  let tokensUsed = workspace.kestrelTokensUsed
  if (result.spent > 0) {
    // Counted in its own table, so guests on the read-only sample are capped too.
    tokensUsed = await addAssistantTokens(result.spent)
    refresh()
  }
  if ("error" in result) return { ok: false, error: result.error, tokensUsed, tokenCap: cap }
  return { ...result.turn, tokensUsed, tokenCap: cap }
}

export async function confirmKestrel(plan: Gameplan): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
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
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.kind === "condition" && item.conditionId === conditionId)
    if (!node) return { ok: false, error: "That condition is not on the chain." }
    const answer = met === "yes" ? true : met === "no" ? false : null
    const groups = study.teams.filter((team) => team.arm === "treatment")
    if (groups.length === 0) node.met = answer
    for (const team of groups) {
      const existing = node.marks?.find((mark) => mark.teamId === team.id)
      applyConditionMark(node, team.id, answer, existing?.asOf, existing?.note)
    }
    const label = met === "yes" ? "in place" : met === "no" ? "missing" : "not set"
    recordPostLiveChange(study, `${node.title} marked ${label}`)
  })
}

export async function connectChain(studyId: string, fromId: string, toId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    if ((study.graph.groups ?? []).some((group) => group.id === fromId || group.id === toId)) {
      return { ok: false, error: "Open the group to change a link." }
    }
    const before = new Set(study.graph.edges.map((edge) => edge.id))
    const connected = linkEnds(study.graph, fromId, toId)
    if ("error" in connected) return { ok: false, error: connected.error }
    for (const edge of study.graph.edges) {
      if (!before.has(edge.id)) forgetUnlink(study, edge.from, edge.to)
    }
  })
}

export async function disconnectChain(studyId: string, edgeId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    if (edgeId.startsWith("bundle-")) return { ok: false, error: "Open the group to change a link." }
    const edge = study.graph.edges.find((item) => item.id === edgeId)
    if (!edge) return { ok: false, error: "That link is not on the chain." }
    rememberUnlink(study, edge.from, edge.to)
    study.graph.edges = study.graph.edges.filter((item) => item.id !== edgeId)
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

export async function saveInspector(studyId: string, nodeId: string, field: string, value: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const locked = study.design.locked
    const deny = () => ({ ok: false as const, error: lockedDesignError() })

    if (field === "title") return renameChainNodeFields(study, node, value)
    if (field === "note") {
      const next = value.trim()
      if (next === (node.note ?? "")) return
      node.note = next || undefined
      recordPostLiveChange(study, `Note on ${node.title}`)
      return
    }
    if (field === "source") {
      const next = sourceFromChoice(value)
      const before = node.source?.adapterId ?? ""
      if ((next?.adapterId ?? "") === before) return
      node.source = next ?? undefined
      recordPostLiveChange(study, next ? `Source on ${node.title} set to ${sourceOptionLabel(next.adapterId)}` : `Source cleared on ${node.title}`)
      return
    }
    if (field === "mark" && node.kind === "condition") {
      const [teamId, answer] = value.split("|")
      if (!teamId || (answer !== "yes" && answer !== "no" && answer !== "unset")) return { ok: false, error: "Choose yes, no, or not checked yet." }
      const item = CONDITION_ITEMS.find((entry) => entry.id === node.conditionId)
      if (item?.kind !== "fact") return { ok: false, error: "That condition is asked in the check-in." }
      const existing = node.marks?.find((mark) => mark.teamId === teamId)
      applyConditionMark(node, teamId, answer === "yes" ? true : answer === "no" ? false : null, existing?.asOf, existing?.note)
      recordPostLiveChange(study, `${node.title} for ${teamId} marked ${answer === "unset" ? "not checked yet" : answer}`)
      return
    }
    if (field === "markAsOf" && node.kind === "condition") {
      const split = value.indexOf("|")
      const teamId = split >= 0 ? value.slice(0, split) : ""
      const date = split >= 0 ? value.slice(split + 1) : ""
      if (!teamId) return { ok: false, error: "Choose a group." }
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Choose a date." }
      const existing = node.marks?.find((mark) => mark.teamId === teamId)
      applyConditionMark(node, teamId, existing?.met ?? null, date, existing?.note)
      recordPostLiveChange(study, `As-of date on ${node.title}`)
      return
    }
    if (field === "markNote" && node.kind === "condition") {
      const split = value.indexOf("|")
      const teamId = split >= 0 ? value.slice(0, split) : ""
      const note = split >= 0 ? value.slice(split + 1) : ""
      if (!teamId) return { ok: false, error: "Choose a group." }
      const existing = node.marks?.find((mark) => mark.teamId === teamId)
      applyConditionMark(node, teamId, existing?.met ?? null, existing?.asOf, note)
      recordPostLiveChange(study, `Note on ${node.title}`)
      return
    }
    if (field === "channel" && node.kind === "experience") {
      if (value !== "email" && value !== "slack") return { ok: false, error: "Choose email or Slack." }
      node.channel = value
      recordPostLiveChange(study, `Check-in channel set to ${value}`)
      return
    }
    if (field === "sender" && node.kind === "experience") {
      node.senderName = value.trim() || undefined
      recordPostLiveChange(study, `Check-in sender on ${node.title}`)
      return
    }

    if (locked) return deny()

    if (field === "audience" && node.kind === "experience") {
      const split = value.indexOf("|")
      const teamId = split >= 0 ? value.slice(0, split) : ""
      const flag = split >= 0 ? value.slice(split + 1) : ""
      if (!teamId || (flag !== "on" && flag !== "off")) return { ok: false, error: "Choose a group." }
      const people = study.teams.filter((team) => team.headcount >= study.privacyFloor)
      const current = new Set(node.audienceTeamIds ?? people.map((team) => team.id))
      if (flag === "on") current.add(teamId)
      else current.delete(teamId)
      const allOn = people.every((team) => current.has(team.id))
      node.audienceTeamIds = allOn ? undefined : [...current]
      return
    }
    if (field === "baselineSendOn" && node.kind === "experience") {
      if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: "Choose a date." }
      node.baselineSendOn = value || undefined
      return
    }
    if (field === "followUpWeek" && node.kind === "experience") {
      if (value !== "last" && value !== "mid") return { ok: false, error: "Choose the follow-up week." }
      node.followUpWeek = value
      return
    }
    if (field === "reminderDays" && node.kind === "experience") {
      const days = Number(value)
      if (!Number.isFinite(days) || days < 1 || days > 30) return { ok: false, error: "Reminder has to be between 1 and 30 days." }
      node.reminderDays = Math.round(days)
      return
    }

    if (field === "tool" && node.kind === "investment") {
      const next = value.trim()
      if (next.length < 2) return { ok: false, error: "Name the tool." }
      study.tool = next
      node.tool = next
      return
    }
    if (field === "vendor" && node.kind === "investment") {
      node.vendor = value.trim() || undefined
      return
    }
    if (field === "owner" && node.kind === "investment") {
      const next = value.trim()
      if (next.length < 2) return { ok: false, error: "Name the owner." }
      study.owner = next
      return
    }
    if (field === "investmentKind" && node.kind === "investment") {
      if (!KINDS.includes(value as InvestmentKind)) return { ok: false, error: "Choose an investment type." }
      study.investmentKind = value as InvestmentKind
      if (study.useThreshold.origin === "harrierstone_default") {
        study.useThreshold.basis = study.investmentKind === "agent" ? "work_items" : "seats"
      }
      refreshGraph(study)
      return
    }
    if (field === "annualCost" && node.kind === "investment") {
      const amount = Number(value)
      if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: "Annual cost cannot be negative." }
      node.annualCost = amount
      return
    }
    if ((field === "licenseAnnual" || field === "usageAnnual" || field === "trainingAnnual") && node.kind === "investment") {
      const amount = Number(value)
      if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: "Cost cannot be negative." }
      const kind = field === "licenseAnnual" ? "licenses" : field === "usageAnnual" ? "usage" : "training"
      upsertCostLine(node, kind, amount)
      return
    }
    if (field === "seats" && node.kind === "investment") {
      const seats = Number(value)
      if (!Number.isFinite(seats) || seats < 0) return { ok: false, error: "Seats cannot be negative." }
      node.seats = Math.round(seats)
      return
    }
    if (field === "rolloutDate" && node.kind === "investment") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: "Choose a go-live date." }
      study.design.rolloutDate = value
      node.rolloutDate = value
      return
    }
    if (field === "headcount" && node.kind === "people" && node.teamId) {
      const count = Number(value)
      if (!Number.isFinite(count) || count < 1) return { ok: false, error: "Headcount has to be at least 1." }
      const team = study.teams.find((item) => item.id === node.teamId)
      if (!team) return { ok: false, error: "Unknown group." }
      team.headcount = Math.round(count)
      node.headcount = team.headcount
      refreshGraph(study)
      return
    }
    if (field === "arm" && node.kind === "people" && node.teamId) {
      if (value !== "treatment" && value !== "control") return { ok: false, error: "Choose whether this group gets it first or waits." }
      const team = study.teams.find((item) => item.id === node.teamId)
      if (!team) return { ok: false, error: "Unknown group." }
      if (team.headcount < study.privacyFloor) {
        return { ok: false, error: `${team.name} is under ${study.privacyFloor}. Groups under ${study.privacyFloor} stay out of the results.` }
      }
      team.arm = value
      refreshGraph(study)
      return
    }
    if (node.kind === "use" && (field === "useShare" || field === "useBasis" || field === "useReason" || field === "cadence")) {
      return saveUseField(study, node, field, value)
    }
    if (node.kind === "outcome" && node.metricId && (field === "unit" || field === "direction" || field === "measured" || field === "primary")) {
      return saveOutcomeField(study, node, field, value)
    }
    if (field === "compared" && node.kind === "outcome") {
      const [teamId, flag] = value.split(":")
      return setComparedGroup(study, node, teamId ?? "", flag === "on")
    }
    return { ok: false, error: "That field cannot be saved from here." }
  })
}

function renameChainNodeFields(study: Study, node: Study["graph"]["nodes"][number], title: string): ActionResult | void {
  const next = title.trim()
  if (next.length < 2) return { ok: false, error: "Give the node a short name." }
  if (next === node.title) return
  recordPostLiveChange(study, `Renamed ${node.title} to ${next}`)
  node.title = next
  if (node.kind === "people" && node.teamId) {
    const team = study.teams.find((item) => item.id === node.teamId)
    if (team) team.name = next
  }
  if (node.kind === "outcome" && node.metricId) {
    const metric = study.metrics.find((item) => item.id === node.metricId)
    if (metric) metric.name = next
  }
  if (node.kind === "investment") {
    study.tool = next
    node.tool = next
  }
}

function saveUseField(study: Study, node: Study["graph"]["nodes"][number], field: string, value: string): ActionResult | void {
  const threshold = { ...(node.threshold ?? study.useThreshold) }
  if (field === "cadence") {
    if (value !== "daily" && value !== "weekly" && value !== "monthly") return { ok: false, error: "Choose a cadence." }
    node.cadence = value
    return
  }
  if (field === "useBasis") {
    if (value !== "seats" && value !== "work_items") return { ok: false, error: "Choose what counts as use." }
    threshold.basis = value
    node.threshold = threshold
    return
  }
  if (field === "useReason") {
    node.thresholdReason = value.trim() || undefined
    const share = threshold.share
    if (Math.abs(share - 0.5) > 0.2 && (node.thresholdReason ?? "").length < 8) {
      threshold.confirmed = false
      node.threshold = threshold
      syncUseConfirmation(study)
      return { ok: true, warnings: ["Give a one-line reason when the use target is more than 20 points from 50%."] }
    }
    threshold.confirmed = true
    node.threshold = threshold
    syncUseConfirmation(study)
    return
  }
  const sharePct = Number(value)
  if (!Number.isFinite(sharePct) || sharePct <= 0 || sharePct > 100) {
    return { ok: false, error: "The use target has to be above 0% and no more than 100%." }
  }
  if (Math.abs(sharePct - 50) > 20 && (node.thresholdReason ?? "").length < 8) {
    threshold.share = sharePct / 100
    threshold.origin = "client"
    threshold.confirmed = false
    node.threshold = threshold
    syncUseConfirmation(study)
    return { ok: true, warnings: ["Give a one-line reason when the use target is more than 20 points from 50%."] }
  }
  threshold.share = sharePct / 100
  threshold.origin = sharePct === 50 ? "harrierstone_default" : "client"
  threshold.confirmed = true
  node.threshold = threshold
  syncUseConfirmation(study)
}

function syncUseConfirmation(study: Study) {
  const uses = study.graph.nodes.filter((item) => item.kind === "use")
  study.useThreshold.confirmed = uses.length > 0 && uses.every((item) => item.threshold?.confirmed)
}

function saveOutcomeField(study: Study, node: Study["graph"]["nodes"][number], field: string, value: string): ActionResult | void {
  const metric = study.metrics.find((item) => item.id === node.metricId)
  if (!metric) return { ok: false, error: "That metric is not on the study." }
  if (field === "unit") {
    const next = value.trim()
    if (!next) return { ok: false, error: "Name the unit." }
    metric.unit = next
    return
  }
  if (field === "direction") {
    if (value !== "higher_better" && value !== "lower_better") return { ok: false, error: "Choose which direction is better." }
    metric.direction = value
    return
  }
  if (field === "measured") {
    metric.description = value.trim()
    metric.sourceHint = value.trim() || metric.sourceHint
    return
  }
  if (field === "primary") {
    if (value === "yes") {
      if (metric.addedAfterGoLive) return { ok: false, error: "An outcome added after go-live is not used for the decision." }
      study.primaryMetricId = metric.id
      for (const item of study.graph.nodes) {
        if (item.kind === "outcome") item.primary = item.metricId === metric.id
      }
    }
  }
}

function setComparedGroup(study: Study, outcome: Study["graph"]["nodes"][number], teamId: string, on: boolean): ActionResult | void {
  const people = study.graph.nodes.find((item) => item.kind === "people" && item.teamId === teamId)
  if (!people) return { ok: false, error: "Unknown group." }
  const use = study.graph.nodes.find((item) => item.kind === "use" && item.teamId === teamId)
  const from = people.arm === "control" || !use ? people.id : use.id
  const existing = study.graph.edges.find((edge) => edge.from === from && edge.to === outcome.id)
  if (on) {
    forgetUnlink(study, from, outcome.id)
    if (!existing) {
      const linked = link(study.graph, from, outcome.id, { rationale: `${people.title} is compared on ${outcome.title}.` })
      if ("error" in linked) return { ok: false, error: linked.error }
    }
    return
  }
  rememberUnlink(study, from, outcome.id)
  if (existing) study.graph.edges = study.graph.edges.filter((edge) => edge.id !== existing.id)
}

export async function saveLink(studyId: string, edgeId: string, rationale: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    const edge = study.graph.edges.find((item) => item.id === edgeId)
    if (!edge) return { ok: false, error: "That link is not on the chain." }
    const next = rationale.trim()
    if (next.length > 0 && next.length < 8) return { ok: false, error: "Write a short reason for the link, or leave it blank." }
    edge.rationale = next || undefined
  })
}

export async function saveStudyField(studyId: string, field: string, value: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (field === "name") {
      const next = value.trim()
      if (next.length < 2) return { ok: false, error: "Name the study." }
      study.name = next
      return
    }
    if (field === "population") {
      const next = value.trim()
      if (!next) return { ok: false, error: "Say who it covers." }
      study.population = next
      return
    }
    if (field === "functionId") {
      if (!FUNCTIONS.includes(value as FunctionId)) return { ok: false, error: "Choose a function." }
      if (value !== study.functionId) {
        study.functionId = value as FunctionId
        applyTemplateMetrics(study)
        refreshGraph(study)
      }
      return
    }
    if (field === "question") {
      if (!isStudyQuestion(value)) return { ok: false, error: "Choose a question." }
      if (value !== study.question) applyStarter(study, value)
      return
    }
    if (field === "privacyFloor") {
      const floor = Number(value)
      if (!Number.isFinite(floor) || floor < 5) return { ok: false, error: "The privacy floor cannot be lower than 5." }
      study.privacyFloor = Math.round(floor)
      return
    }
    if (field === "summary") {
      study.summary = value.trim()
      return
    }
    if (field === "weeklyLoadedCost") {
      const weekly = Number(value)
      if (!Number.isFinite(weekly) || weekly <= 0) return { ok: false, error: "Loaded pay per person per week has to be a positive number." }
      study.weeklyLoadedCost = weekly
      return
    }
    if (field === "otherSpend") {
      const other = Number(value)
      if (!Number.isFinite(other) || other < 0) return { ok: false, error: "Other spend cannot be negative." }
      study.otherSpend = other
      return
    }
    if (field === "baselineMode") {
      if (value !== "past" && value !== "forward") return { ok: false, error: "Choose a baseline plan." }
      study.design.baselineMode = value
      return
    }
    if (field === "plannedBaselineWeeks") {
      const weeks = Number(value)
      if (!Number.isFinite(weeks) || weeks < 2 || weeks > 26) return { ok: false, error: "Plan on 2 to 26 baseline weeks." }
      study.design.plannedBaselineWeeks = Math.round(weeks)
      return
    }
    if (field === "showExperience" || field === "showConditions") {
      if (value !== "on" && value !== "off") return { ok: false, error: "Choose on or off." }
      setOptionalBlock(study, field === "showExperience" ? "experience" : "conditions", value === "on")
      return
    }
    return { ok: false, error: "That setting cannot be saved from here." }
  })
}

export async function setNodeNote(studyId: string, nodeId: string, note: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const next = note.trim()
    if (next === (node.note ?? "")) return
    node.note = next || undefined
    recordPostLiveChange(study, `Note on ${node.title}`)
  })
}

export async function addCanvasTeam(
  studyId: string,
  arm: "treatment" | "control",
  name: string,
  headcount: number,
  titles: { title: string; headcount: number }[],
): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const placed = addNamedTeam(study, { name, headcount, arm, titles })
    if ("error" in placed) return { ok: false, error: placed.error }
  })
}

export async function addCanvasOutcome(
  studyId: string,
  choice: { metricId: string } | { name: string; unit: string; direction: "higher_better" | "lower_better" },
): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const placed = addOutcomeChoice(study, choice)
    if ("error" in placed) return { ok: false, error: placed.error }
  })
}

export async function addCanvasAgent(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const placed = addAgentNode(study)
    if ("error" in placed) return { ok: false, error: placed.error }
  })
}

export async function removeCanvasNode(studyId: string, nodeId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    if (study.design.locked) {
      const metric = node.metricId ? study.metrics.find((item) => item.id === node.metricId) : null
      if (!(node.kind === "outcome" && metric?.addedAfterGoLive)) return { ok: false, error: lockedDesignError() }
    }
    if (node.kind === "investment" || node.kind === "value") {
      return { ok: false, error: "Start and Results stay on the canvas. Edit them instead of deleting." }
    }
    if (node.kind === "people" && node.teamId) {
      const team = study.teams.find((item) => item.id === node.teamId)
      study.teams = study.teams.filter((item) => item.id !== node.teamId)
      if (team) dropUnusedRoles(study, team)
      refreshGraph(study)
      return
    }
    if (node.kind === "outcome" && node.metricId) {
      const metric = study.metrics.find((item) => item.id === node.metricId)
      if (study.metricsLocked && !metric?.addedAfterGoLive) return { ok: false, error: lockedDesignError() }
      if (study.metrics.length <= 1) return { ok: false, error: "Keep at least one metric on the canvas." }
      study.metrics = study.metrics.filter((item) => item.id !== node.metricId)
      if (study.primaryMetricId === node.metricId) study.primaryMetricId = study.metrics[0]?.id ?? null
      refreshGraph(study)
      return
    }
    return { ok: false, error: "That node cannot be removed from the canvas." }
  })
}

export async function restoreCanvas(studyId: string, snapshot: CanvasSnapshot): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) {
      if (!study.graph || !snapshot.graph) return
      for (const node of snapshot.graph.nodes) {
        const live = study.graph.nodes.find((item) => item.id === node.id)
        if (live) {
          live.x = node.x
          live.y = node.y
        }
      }
      for (const group of snapshot.graph.groups ?? []) {
        const live = study.graph.groups?.find((item) => item.id === group.id)
        if (!live) continue
        live.x = group.x
        live.y = group.y
        live.width = group.width
        live.height = group.height
        live.collapsed = group.collapsed
        live.childIds = [...group.childIds]
      }
      return
    }
    study.teams = snapshot.teams
    study.roles = snapshot.roles
    study.metrics = snapshot.metrics
    study.primaryMetricId = snapshot.primaryMetricId
    study.investmentKind = snapshot.investmentKind
    study.useThreshold = snapshot.useThreshold
    study.graph = snapshot.graph
  })
}

export async function groupCanvasNodes(studyId: string, ids: string[], title = "Group"): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    const next = addGroup(study.graph.groups, study.graph.nodes, ids, title)
    if ("error" in next) return { ok: false, error: next.error }
    study.graph.groups = next
  })
}

export async function ungroupCanvas(studyId: string, groupId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) return
    const next = removeGroup(study.graph.groups, groupId)
    if ("error" in next) return { ok: false, error: next.error }
    study.graph.groups = next
  })
}

export async function renameCanvasGroup(studyId: string, groupId: string, title: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph?.groups) return
    const group = study.graph.groups.find((item) => item.id === groupId)
    if (!group) return { ok: false, error: "That group is gone." }
    const name = title.trim()
    if (name.length < 1) return { ok: false, error: "Name the group." }
    group.title = name
  })
}

export async function toggleCanvasGroup(studyId: string, groupId: string, collapsed: boolean): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) return
    openGroup(study.graph, groupId, collapsed)
  })
}

export async function splitCanvasGroup(studyId: string, groupId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) return
    const next = splitGroup(study.graph.groups, groupId)
    if ("error" in next) return { ok: false, error: next.error }
    study.graph.groups = next
  })
}

export async function placeCanvasNode(studyId: string, nodeId: string, x: number, y: number, groupId: string | null): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const node = study.graph.nodes.find((item) => item.id === nodeId)
    if (!node) return { ok: false, error: "That node is not on the canvas." }
    const currentGroup = (study.graph.groups ?? []).find((group) => group.childIds.includes(nodeId))
    const currentId = currentGroup?.id ?? null
    if (study.design.locked) {
      if (groupId !== currentId) return { ok: false, error: lockedDesignError() }
      node.x = x
      node.y = y
      if (currentGroup && !currentGroup.collapsed) {
        currentGroup.childIds = [...currentGroup.childIds].sort((a, b) => {
          const ay = study.graph.nodes.find((item) => item.id === a)?.y ?? 0
          const by = study.graph.nodes.find((item) => item.id === b)?.y ?? 0
          return ay - by
        })
        stackGroupMembers(study.graph, currentGroup.id)
        placeWaitsUnderFirst(study.graph)
      }
      return
    }
    if (node.kind === "people" && (groupId === "group-waits" || groupId === "group-gets-it-first")) {
      const arm = groupId === "group-waits" ? "control" : "treatment"
      if (node.arm !== arm) {
        const moved = moveTeamToArm(study, nodeId, arm)
        if ("error" in moved) return { ok: false, error: moved.error }
      }
    }
    const placed = placeInGroup(study, nodeId, x, y, groupId)
    if ("error" in placed) return { ok: false, error: placed.error }
    if (groupId) {
      const group = study.graph.groups?.find((item) => item.id === groupId)
      if (group && !group.collapsed) {
        group.childIds = [...group.childIds].sort((a, b) => {
          const ay = study.graph.nodes.find((item) => item.id === a)?.y ?? 0
          const by = study.graph.nodes.find((item) => item.id === b)?.y ?? 0
          return ay - by
        })
        stackGroupMembers(study.graph, group.id)
        placeWaitsUnderFirst(study.graph)
      }
    }
  })
}

export async function tidyCanvas(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    tidyCanvasLayout(study.graph)
  })
}

export async function moveCanvasNodes(
  studyId: string,
  positions: { id: string; x: number; y: number }[],
  groups: { id: string; x: number; y: number }[] = [],
): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    for (const position of positions) {
      const node = study.graph.nodes.find((item) => item.id === position.id)
      if (node) {
        node.x = position.x
        node.y = position.y
      }
    }
    for (const position of groups) {
      const group = study.graph.groups?.find((item) => item.id === position.id)
      if (group) {
        group.x = position.x
        group.y = position.y
      }
    }
  })
}

export async function alignCanvas(studyId: string, ids: string[], mode: "left" | "top" | "distribute"): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (!study.graph) refreshGraph(study)
    study.graph.nodes = alignNodes(study.graph.nodes, ids, mode)
    for (const group of study.graph.groups ?? []) {
      if (!group.childIds.some((id) => ids.includes(id))) continue
      const bounds = groupBounds(study.graph.nodes, group.childIds)
      if (bounds) Object.assign(group, bounds)
    }
  })
}

export async function duplicateCanvasNodes(studyId: string, ids: string[]): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    return duplicateSelection(study, ids)
  })
}

export async function splitCanvasPeople(studyId: string, nodeId: string, parts: { name: string; headcount: number }[]): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const result = splitPeople(study, nodeId, parts)
    if ("error" in result) return { ok: false, error: result.error }
  })
}

export async function mergeCanvasPeople(studyId: string, ids: string[]): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const result = mergePeople(study, ids)
    if ("error" in result) return { ok: false, error: result.error }
  })
}

export async function deleteCanvasNodes(studyId: string, ids: string[]): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    let removed = 0
    let reason = "That node cannot be removed from the canvas."
    for (const nodeId of ids) {
      const node = study.graph.nodes.find((item) => item.id === nodeId)
      if (!node) continue
      if (study.design.locked) {
        const metric = node.metricId ? study.metrics.find((item) => item.id === node.metricId) : null
        if (!(node.kind === "outcome" && metric?.addedAfterGoLive)) {
          reason = lockedDesignError()
          continue
        }
      }
      if (node.kind === "investment" || node.kind === "verdict" || node.kind === "value") {
        reason = "Investment and Decision stay on the canvas."
        continue
      }
      if (node.kind === "people" && node.teamId) {
        const team = study.teams.find((item) => item.id === node.teamId)
        study.teams = study.teams.filter((item) => item.id !== node.teamId)
        if (team) dropUnusedRoles(study, team)
        removed += 1
        continue
      }
      if (node.kind === "outcome" && node.metricId) {
        const metric = study.metrics.find((item) => item.id === node.metricId)
        if (study.metricsLocked && !metric?.addedAfterGoLive) {
          reason = lockedDesignError()
          continue
        }
        if (study.metrics.length - removed <= 1) {
          reason = "Keep at least one metric on the canvas."
          continue
        }
        study.metrics = study.metrics.filter((item) => item.id !== node.metricId)
        if (study.primaryMetricId === node.metricId) study.primaryMetricId = study.metrics[0]?.id ?? null
        removed += 1
      }
    }
    if (removed === 0) return { ok: false, error: reason }
    refreshGraph(study)
  })
}

export async function saveChainTemplate(studyId: string, name: string): Promise<ActionResult> {
  const sample = await refuseSample()
  if (sample) return sample
  const blocked = await refuseGuest()
  if (blocked) return blocked
  const study = await getStudy(studyId)
  if (!study) return { ok: false, error: "That study is no longer here." }
  const status = studyStatus(study)
  if (status === "live") return { ok: false, error: "Save a template from a draft or an ended study." }
  const label = name.trim()
  if (label.length < 2) return { ok: false, error: "Name the template." }
  if (!study.graph) refreshGraph(study)
  const workspace = await getWorkspace()
  const saved = serializeTemplate(study, label)
  saved.category = study.templateCategory || "saved"
  workspace.templates = [saved, ...workspace.templates].slice(0, 24)
  await saveWorkspace(workspace)
  revalidatePath("/studies/new")
  return { ok: true }
}

export async function setValueConversion(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  const kind = text(formData, "kind")
  return await edit(id, (study) => {
    if (!study.graph) refreshGraph(study)
    const metricId = text(formData, "metricId") || study.primaryMetricId
    const value =
      study.graph.nodes.find((item) => item.kind === "value" && item.metricId === metricId) ??
      study.graph.nodes.find((item) => item.kind === "value")
    if (!value) return { ok: false, error: "Value is missing from the chain." }
    if (kind === "none") {
      value.conversion = { kind: "none" }
      const metric = study.metrics.find((item) => item.id === value.metricId)
      value.title = metric?.name ?? value.title
      return
    }
    if (kind === "dollars") {
      value.conversion = { kind: "dollars" }
      const metric = study.metrics.find((item) => item.id === value.metricId)
      value.title = metric?.name ?? value.title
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
        approval: "pending",
        document: value.conversion?.kind === "rate" ? value.conversion.document : undefined,
        financeEmail: value.conversion?.kind === "rate" ? value.conversion.financeEmail : undefined,
        overrides: value.conversion?.kind === "rate" ? value.conversion.overrides : [],
      }
      value.title = `$${amount} per ${unit}`
      recordPostLiveChange(study, rateAddedLine(date))
      return
    }
    return { ok: false, error: "Unknown value conversion." }
  })
}

function valueNode(study: Study, metricId: string) {
  if (!study.graph) refreshGraph(study)
  return (
    study.graph.nodes.find((item) => item.kind === "value" && item.metricId === metricId) ??
    study.graph.nodes.find((item) => item.kind === "value")
  )
}

export async function applyDefaultValueRate(studyId: string, metricId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const value = valueNode(study, metricId)
    if (!value) return { ok: false, error: "Value is missing from the chain." }
    const rate = defaultRate(study.weeklyLoadedCost, todayISO())
    if (!rate) return { ok: false, error: "Set loaded pay per person per week before using the default." }
    value.conversion = rate
    value.title = `$${rate.amount} per hour`
    recordPostLiveChange(study, "Value uses the default loaded cost per hour")
  })
}

export async function requestFinanceRate(studyId: string, metricId: string, name: string, email: string): Promise<ActionResult> {
  const person = name.trim()
  if (person.length < 2) return { ok: false, error: "Name the finance owner." }
  if (!validEmail(email)) return { ok: false, error: "Enter the finance owner's email." }
  return await edit(studyId, (study) => {
    const value = valueNode(study, metricId)
    if (!value || value.conversion?.kind !== "rate") return { ok: false, error: "Enter a rate before asking finance." }
    value.conversion = {
      ...value.conversion,
      owner: person,
      financeEmail: email.trim(),
      isDefault: value.conversion.isDefault,
      approval: "pending",
    }
    recordPostLiveChange(study, `Asked ${person} to approve the rate`)
  })
}

export async function approveValueRate(studyId: string, metricId: string, document: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const value = valueNode(study, metricId)
    if (!value || value.conversion?.kind !== "rate") return { ok: false, error: "Enter a rate before approving it." }
    if (!value.conversion.owner.trim()) return { ok: false, error: "Name the finance owner before approving." }
    const date = todayISO()
    value.conversion = {
      ...value.conversion,
      isDefault: false,
      approval: "approved",
      date,
      document: document.trim() || value.conversion.document,
    }
    recordPostLiveChange(study, `Rate approved by ${value.conversion.owner}`)
  })
}

export async function quoteValueRate(studyId: string, metricId: string, kind: "ticket" | "deal", left: string, right: string): Promise<ActionResult> {
  const a = Number(left)
  const b = Number(right)
  const amount = kind === "ticket" ? ticketCost(a, b) : dealRevenue(a, b / 100)
  if (amount == null) {
    return { ok: false, error: kind === "ticket" ? "Enter the support budget and the ticket count." : "Enter the average deal size and a margin between 1 and 100." }
  }
  return await edit(studyId, (study) => {
    const value = valueNode(study, metricId)
    if (!value) return { ok: false, error: "Value is missing from the chain." }
    const unit = kind === "ticket" ? "ticket" : "deal"
    const source = kind === "ticket" ? "Support budget divided by tickets" : "Average deal size times margin"
    value.conversion = {
      kind: "rate",
      amount,
      unit,
      source,
      date: todayISO(),
      owner: "",
      isDefault: true,
      approval: "default",
      overrides: value.conversion?.kind === "rate" ? value.conversion.overrides : [],
    }
    value.title = `$${amount} per ${unit}`
    recordPostLiveChange(study, `Value uses a ${source.toLowerCase()} suggestion`)
  })
}

export async function lockAndGoLive(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (!study.graph) refreshGraph(study)
    const gaps = requiredChecklistGaps(study)
    if (gaps.length > 0) return { ok: false, error: gaps.join(" ") }
    const already = study.design.locked
    applyGoLive(study)
    refreshGraph(study)
    if (!already && study.design.retrospective) {
      return { ok: true, warnings: ["Measurement data was already loaded, so this lock is retrospective. The estimate describes what is recorded."] }
    }
  })
}

export async function endStudyNow(studyId: string): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    const error = endStudyEarly(study)
    if (error) return { ok: false, error }
  })
}

export async function recordOwnerDecision(studyId: string, choice: string, reason: string): Promise<ActionResult> {
  const allowed = ["keep", "expand", "cut", "change", "extend"] as const
  if (!allowed.includes(choice as (typeof allowed)[number])) return { ok: false, error: "Pick Keep, Expand, Cut, Change the rollout, or Extend the study." }
  const note = reason.trim()
  if (note.length < 8) return { ok: false, error: "Write a one-sentence reason." }
  return await edit(studyId, (study) => {
    if (!study.design.locked) return { ok: false, error: "Lock and go live before recording a decision." }
    const at = todayISO()
    study.ownerDecision = {
      choice: choice as (typeof allowed)[number],
      reason: note,
      by: study.owner,
      at,
    }
    recordPostLiveChange(study, `Decision recorded: ${choice}. ${note}`)
  })
}

export async function confirmStudyBar(studyId: string, field: "bar" | "cost", on: boolean): Promise<ActionResult> {
  return await edit(studyId, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    if (field === "bar") study.design.barConfirmed = on
    else study.design.costComparisonConfirmed = on
  })
}

export async function startFollowUp(studyId: string): Promise<ActionResult> {
  const source = await getStudy(studyId)
  if (!source) return { ok: false, error: "That study is no longer here." }
  if (await isReadOnlySample(source)) return { ok: false, error: SAMPLE_READ_ONLY }
  if (source.followUpStudyId) return { ok: true, nodeId: source.followUpStudyId }
  if (!source.design.locked && !source.wentLiveAt) {
    return { ok: false, error: "Lock and go live before starting a follow-up." }
  }
  if (!rolloutFinished(source)) {
    const error = endStudyEarly(source)
    if (error) return { ok: false, error }
  }
  const next = buildFollowUp(source)
  source.followUpStudyId = next.id
  const workspace = await getWorkspace()
  const streams = matchingStreamsForTeams(
    workspace,
    next.teams.map((team) => team.id),
    next.primaryMetricId ? [next.primaryMetricId] : undefined,
  )
  const stream = streams[0]
  if (stream && next.primaryMetricId) attachStreamBaseline(next, stream, next.primaryMetricId)
  next.design.retrospective = false
  next.design.locked = false
  await saveStudy(source)
  await saveStudy(next)
  refresh(source.id)
  refresh(next.id)
  return { ok: true, nodeId: next.id }
}

export async function goLive(studyId: string): Promise<ActionResult> {
  return lockAndGoLive(studyId)
}

export async function setBaselinePlan(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = text(formData, "id")
  return await edit(id, (study) => {
    if (study.design.locked) return { ok: false, error: lockedDesignError() }
    const mode = text(formData, "baselineMode")
    if (mode !== "past" && mode !== "forward") return { ok: false, error: "Say whether past weeks are already recorded, or capture the baseline forward." }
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

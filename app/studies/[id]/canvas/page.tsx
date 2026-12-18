import { notFound, redirect } from "next/navigation"
import { after } from "next/server"
import { StudyCanvas } from "@/components/study-canvas"
import { analyze } from "@/lib/analysis"
import { isPre } from "@/lib/dates"
import { formatValue } from "@/lib/format"
import { listOccupations } from "@/lib/ontology"
import { weekCounts } from "@/lib/progress"
import type { CheckInPanel } from "@/lib/checkin"
import { checkInStatus } from "@/lib/checkin-store"
import { hasConnectorKey } from "@/lib/connector/secret-box"
import { database } from "@/lib/db"
import { mailConfigured } from "@/lib/mail"
import { asMember, currentAccess, getStudy, getWorkspace, isReadOnlySample, shows } from "@/lib/store"
import { readingHistory, recordReading, type StoredReading } from "@/lib/readings"
import { listTemplates } from "@/lib/templates"
import type { Arm, Study } from "@/lib/types"

export const maxDuration = 60

export default async function CanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ mode?: string; panel?: string; face?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  if (query.mode === "design" || query.mode === "live" || query.mode === "read") {
    const next = query.mode === "design" ? "build" : query.mode === "live" ? "run" : "report"
    const forwarded = new URLSearchParams({ mode: next })
    if (query.panel) forwarded.set("panel", query.panel)
    if (query.face) forwarded.set("face", query.face)
    redirect(`/studies/${id}/canvas?${forwarded.toString()}`)
  }
  const study = await getStudy(id)
  if (!study) notFound()
  const report = analyze(study)
  const weeks = weekCounts(study)
  const metric = study.metrics.find((item) => item.id === study.primaryMetricId)
  const treat = armBaseline(study, "treatment")
  const control = armBaseline(study, "control")
  let balance: string | null = null
  if (metric && treat != null && control != null) {
    balance = `Before the rollout, Gets it first was at ${formatValue(treat, metric.unit)} ${metric.unit === "share" ? "" : metric.unit} and Waits at ${formatValue(control, metric.unit)} ${metric.unit === "share" ? "" : metric.unit}.`
  }
  const workspace = await getWorkspace()
  const access = await currentAccess()
  let checkin: CheckInPanel | null = null
  if (!access.sample && access.role && study.showExperience !== false) {
    const status = await checkInStatus(database(), access.companyId, study.id)
    checkin = {
      mailReady: mailConfigured(),
      storeReady: hasConnectorKey(),
      recipients: status.recipients,
      stopped: status.stopped,
      waves: status.waves.map((wave) => ({
        slot: wave.slot,
        sentAt: wave.sentAt,
        closesAt: wave.closesAt,
        invited: wave.invited,
        emailed: wave.emailed,
        replied: wave.replied,
        resultsSaved: wave.resultsSavedAt != null,
        byTeam: wave.byTeam,
      })),
    }
  }
  let history: StoredReading[] = []
  if (!access.sample && access.role && study.design.locked) {
    // A missing history never takes the study down with it.
    history = await asMember((tx, companyId) => readingHistory(tx, companyId, study.id)).catch((error) => {
      console.error("Reading history not loaded", error)
      return []
    })
    after(() => recordReading(database(), access.companyId, study, report).catch((error) => console.error("Reading not stored", error)))
  }
  return (
    <StudyCanvas
      study={study}
      report={report}
      occupations={listOccupations()}
      templates={listTemplates()}
      connections={workspace.connections}
      checkin={checkin}
      history={history}
      balance={balance}
      postAlreadyIn={weeks.post >= 2}
      peers={workspace.benchmarkPeers}
      privacyFloor={workspace.privacyFloor}
      readOnly={(await isReadOnlySample(study)) || !(await shows("study.edit"))}
    />
  )
}

function armBaseline(study: Study, arm: Arm): number | null {
  const teams = new Set(study.teams.filter((team) => team.arm === arm).map((team) => team.id))
  const rows = study.outcomes.filter(
    (point) => point.metricId === study.primaryMetricId && teams.has(point.teamId) && isPre(point.period, study.design.rolloutDate),
  )
  if (rows.length === 0) return null
  return rows.reduce((sum, row) => sum + row.value, 0) / rows.length
}

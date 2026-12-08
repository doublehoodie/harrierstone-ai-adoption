import { notFound } from "next/navigation"
import { StudyCanvas } from "@/components/study-canvas"
import { analyze } from "@/lib/analysis"
import { getStudy } from "@/lib/store"

export default async function CanvasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const study = getStudy(id)
  if (!study) notFound()
  const report = analyze(study)
  return <StudyCanvas study={study} report={report} />
}

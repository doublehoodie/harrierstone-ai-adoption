import { redirect } from "next/navigation"
import { defaultMode } from "@/lib/status"
import { getStudy } from "@/lib/store"
import { notFound } from "next/navigation"

export default async function StudyHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const study = await getStudy(id)
  if (!study) notFound()
  redirect(`/studies/${id}/canvas?mode=${defaultMode(study)}`)
}

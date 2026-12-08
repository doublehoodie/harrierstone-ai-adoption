import { notFound } from "next/navigation"
import { ChecklistPanel } from "@/components/checklist-panel"
import { getStudy } from "@/lib/store"

export default async function ChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const study = getStudy(id)
  if (!study) notFound()
  return <ChecklistPanel study={study} />
}

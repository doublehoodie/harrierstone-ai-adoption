import { redirect } from "next/navigation"
import { getStudy } from "@/lib/store"
import { notFound } from "next/navigation"

/** Report lives in studio Read mode. */
export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!(await getStudy(id))) notFound()
  redirect(`/studies/${id}/canvas?mode=report`)
}

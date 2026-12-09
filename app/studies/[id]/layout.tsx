import { notFound } from "next/navigation"
import { getStudy } from "@/lib/store"

export default async function StudyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params
  const study = await getStudy(id)
  if (!study) notFound()
  return <div className="study-studio-root">{children}</div>
}

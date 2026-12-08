import { redirect } from "next/navigation"

export default async function ChecklistRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/studies/${id}/canvas?mode=design&panel=checklist`)
}

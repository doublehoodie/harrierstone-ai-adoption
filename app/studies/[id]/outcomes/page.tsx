import { redirect } from "next/navigation"

export default async function OutcomesRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/studies/${id}/canvas?face=metrics`)
}

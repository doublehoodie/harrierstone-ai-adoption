import { redirect } from "next/navigation"

export default async function SetupRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/studies/${id}/canvas?face=start`)
}

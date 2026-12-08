import { redirect } from "next/navigation"

export default async function DecideRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/studies/${id}/report`)
}
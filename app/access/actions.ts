"use server"

import { redirect } from "next/navigation"
import { readInvite } from "@/lib/access-token"
import { newSid, setSessionCookie } from "@/lib/session"

/** Public: opens a guest visit from a demo link. A guest sees only the Sample company, read-only. */
export async function redeemInvite(formData: FormData): Promise<void> {
  const result = readInvite(String(formData.get("token") ?? ""))
  if (!result.ok) redirect("/access?expired=1")
  await setSessionCookie({ role: "guest", sid: newSid(), exp: result.invite.exp, name: result.invite.name })
  redirect("/rollouts")
}

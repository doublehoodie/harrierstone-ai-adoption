import type { Flag, Plan } from "./admin"

export const PLAN_LABEL: Record<Plan, string> = { trial: "Trial", pilot: "Pilot", paid: "Paid", ended: "Ended" }

export const FLAG_LABEL: Record<Flag, string> = {
  paused: "Access paused",
  no_owner_yet: "Nobody has joined",
  no_sign_in: "No sign-in for 14 days",
  stale_invite: "Invitation unused for 7 days",
  contract_ending: "Contract ends within 60 days",
  assistant_high: "Assistant over 80% of allowance",
}

/** "2 days ago", "Today", or "Never". */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never"
  const days = Math.floor((now - Date.parse(iso)) / 86400000)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 60) return `${days} days ago`
  return `${Math.floor(days / 30)} months ago`
}

export function percent(part: number, whole: number): string {
  if (whole <= 0) return "0%"
  return `${Math.round((part / whole) * 100)}%`
}

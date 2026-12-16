import type { Role } from "../db/schema"

/**
 * What each role may do. The database enforces the same split with row-level security
 * (see db/schema.ts), so a missed check here still cannot write where the role is not allowed.
 * There is no limit on how many people hold a role; a company always keeps at least one owner.
 */
export const CAPABILITIES = [
  "study.edit",
  "study.decide",
  "study.delete",
  "rate.approve",
  "tool.edit",
  "data.upload",
  "company.settings",
  "company.connections",
  "team.manage",
  "audit.read",
  "company.export",
  "company.delete",
] as const

export type Capability = (typeof CAPABILITIES)[number]

const MATRIX: Record<Role, readonly Capability[]> = {
  owner: CAPABILITIES,
  study_lead: ["study.edit", "study.decide", "study.delete", "tool.edit", "data.upload"],
  finance_approver: ["rate.approve", "tool.edit", "data.upload"],
  viewer: [],
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  study_lead: "Study lead",
  finance_approver: "Finance approver",
  viewer: "Viewer",
}

export const ROLE_NOTE: Record<Role, string> = {
  owner: "Everything, including people, settings, connections and company data.",
  study_lead: "Builds and runs studies, records decisions, manages tools, uploads data.",
  finance_approver: "Approves value rates, manages tool costs, uploads data.",
  viewer: "Sees everything, changes nothing.",
}

/** Null role means no company role: a guest, a visitor, or anyone viewing the Sample company. */
export function can(role: Role | null, capability: Capability): boolean {
  return role != null && MATRIX[role].includes(capability)
}

export function capabilitiesOf(role: Role | null): Capability[] {
  return role ? [...MATRIX[role]] : []
}

export function deniedMessage(role: Role | null): string {
  if (!role) return "Sign in to your company to make changes."
  return `${ROLE_LABEL[role]}s can't make this change. Ask an owner.`
}

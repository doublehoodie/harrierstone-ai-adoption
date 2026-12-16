import { NextResponse } from "next/server"
import { companyMembers, openInvitations, readAudit } from "@/lib/repo"
import { asMember, audit, currentAccess, getWorkspace, guard, listStudies } from "@/lib/store"

export const dynamic = "force-dynamic"

/** Everything the company has stored, as one JSON file. Owners only. */
export async function GET() {
  const denied = await guard("company.export")
  if (denied) return NextResponse.json({ error: denied.error }, { status: 403 })
  const access = await currentAccess()
  const company = access.companies.find((item) => item.id === access.companyId)
  const [workspace, studies, members, invitations, auditLog] = await Promise.all([
    getWorkspace(),
    listStudies(),
    asMember((tx, companyId) => companyMembers(tx, companyId)),
    asMember((tx, companyId) => openInvitations(tx, companyId)),
    asMember((tx, companyId) => readAudit(tx, companyId, 10000)),
  ])
  await audit("company.exported", company?.name ?? null, { studies: studies.length })
  // Connector keys never leave the server: the workspace keeps addresses and dates only.
  const body = JSON.stringify(
    { exportedAt: new Date().toISOString(), company: { id: access.companyId, name: company?.name ?? workspace.company }, workspace, studies, members, invitations, auditLog },
    null,
    2,
  )
  const slug = (company?.name ?? "company").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "company"
  return new NextResponse(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="harrierstone-${slug}-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "no-store",
    },
  })
}

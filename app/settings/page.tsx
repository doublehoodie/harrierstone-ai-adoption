import Link from "next/link"
import { CalendarFeed } from "@/components/calendar-feed"
import { ConnectedAccounts } from "@/components/connector-list"
import { SampleDataControls } from "@/components/client"
import { Icon, type IconName } from "@/components/icon"
import { SettingsForm } from "@/components/settings-form"
import { DeleteCompany, TeamPanel } from "@/components/team"
import { connectableSources } from "@/lib/connectors"
import { can, type Capability } from "@/lib/permissions"
import { companyMembers, openInvitations, readAudit } from "@/lib/repo"
import { asMember, currentAccess, getWorkspace } from "@/lib/store"
import { connectedCount } from "@/lib/workspace"

function timeZones(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone")
  return zones.includes(current) ? zones : [current, ...zones]
}

type SectionId = "general" | "team" | "connectors" | "privacy" | "audit" | "data"

/** Each section, and who sees it. Null: anyone. Team needs a company; the rest need the capability. */
const SECTIONS: { id: SectionId; label: string; icon: IconName; needs: Capability | "member" | null }[] = [
  { id: "general", label: "General", icon: "general", needs: null },
  { id: "team", label: "Team", icon: "people", needs: "member" },
  { id: "connectors", label: "Connectors", icon: "connectors", needs: "company.connections" },
  { id: "privacy", label: "Privacy", icon: "privacy", needs: null },
  { id: "audit", label: "Audit log", icon: "history", needs: "audit.read" },
  { id: "data", label: "Company data", icon: "data", needs: "company.export" },
]

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

const ACTION_LABEL: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "invite.sent": "Invited",
  "invite.cancelled": "Cancelled an invitation",
  "invite.accepted": "Joined",
  "member.role_changed": "Changed a role",
  "member.removed": "Removed a person",
  "connection.connected": "Connected",
  "connection.disconnected": "Disconnected",
  "connection.connected_all": "Connected every source",
  "connection.disconnected_all": "Disconnected every source",
  "connection.settings_changed": "Changed a connection's settings",
  "connection.link_created": "Made a link to connect",
  "connection.link_revoked": "Revoked a link to connect",
  "company.settings_changed": "Changed settings",
  "company.exported": "Exported company data",
  "calendar_feed.created": "Made the calendar feed link",
  "design.locked": "Locked and went live",
  "rate.approved": "Approved a value rate",
  "decision.recorded": "Recorded a decision",
  "study.ended_early": "Ended a study early",
  "study.deleted": "Deleted a study",
  "study.exported": "Downloaded a study",
  "tool.removed": "Removed a tool",
  "tool.renewals_stopped": "Stopped renewals",
  "tool.renewals_resumed": "Resumed renewals",
  "access.paused": "Paused access",
  "access.resumed": "Restored access",
  "account.plan_changed": "Changed the plan",
  "data.uploaded": "Uploaded a file",
  "data.rolled_back": "Rolled back an upload",
  "data.downloaded": "Downloaded an uploaded file",
  "data.dropped": "Received a file drop",
  "data.drop_failed": "Refused a file drop with errors",
  "drop_link.created": "Made a drop link",
  "drop_link.revoked": "Revoked a drop link",
}

/** A plain name for each action; an unlisted one, like "study.deleted", reads as "Study deleted". */
function actionLabel(action: string): string {
  if (ACTION_LABEL[action]) return ACTION_LABEL[action]
  const text = action.replace(/[._]/g, " ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function detailText(detail: Record<string, unknown>): string {
  return Object.entries(detail)
    .map(([key, value]) => `${key.replace(/_/g, " ")}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
    .join("; ")
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams
  const access = await currentAccess()
  const viewer = access.viewer
  const member = viewer?.kind === "member" && !access.sample
  const role = access.sample ? null : access.role
  const sections = SECTIONS.filter((item) => item.needs === null || (item.needs === "member" ? member : can(role, item.needs)))
  const current: SectionId = sections.find((item) => item.id === section)?.id ?? "general"
  const workspace = await getWorkspace()
  const sources = connectableSources()
  const on = connectedCount(workspace, sources.map((source) => source.id))
  const owner = can(role, "company.settings")
  const locked = owner ? null : access.sample ? "The Sample company is read-only." : "Only an owner can change these settings."
  const companyName = access.companies.find((item) => item.id === access.companyId)?.name ?? workspace.company

  const team =
    current === "team" && member
      ? await Promise.all([
          asMember((tx, companyId) => companyMembers(tx, companyId)),
          can(role, "team.manage") ? asMember((tx, companyId) => openInvitations(tx, companyId)) : Promise.resolve([]),
        ])
      : null
  const auditLog = current === "audit" && can(role, "audit.read") ? await asMember((tx, companyId) => readAudit(tx, companyId, 200)) : null

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <h1 className="screen-title">Settings</h1>
        <div className="settings-shell">
          <nav className="settings-nav" aria-label="Settings">
            {sections.map((item) => (
              <Link key={item.id} href={`/settings?section=${item.id}`} className={item.id === current ? "settings-link active" : "settings-link"} aria-current={item.id === current ? "page" : undefined}>
                <Icon name={item.icon} size={16} />
                <span>{item.label}</span>
                {item.id === "connectors" && <span className="settings-count">{on}</span>}
              </Link>
            ))}
          </nav>
          <div className="study-content">
            {current === "general" && (
              <section className="card stack">
                <h2 className="font-semibold">General</h2>
                <SettingsForm workspace={workspace} mode="general" zones={timeZones(workspace.timeZone)} readOnly={locked} />
                {owner && (
                  <div className="stack" style={{ marginTop: 24 }}>
                    <h3 className="font-semibold">Calendar feed</h3>
                    <CalendarFeed token={workspace.calendarToken} />
                  </div>
                )}
                {viewer?.kind === "member" && viewer.admin && (
                  <div className="stack" style={{ marginTop: 24 }}>
                    <h3 className="font-semibold">Sample data</h3>
                    <SampleDataControls />
                  </div>
                )}
              </section>
            )}
            {current === "team" && team && viewer?.kind === "member" && (
              <TeamPanel members={team[0]} invitations={team[1]} me={viewer.userId} canManage={can(role, "team.manage")} />
            )}
            {current === "privacy" && (
              <section className="card stack">
                <h2 className="font-semibold">Privacy</h2>
                <SettingsForm workspace={workspace} mode="privacy" zones={[]} readOnly={locked} />
              </section>
            )}
            {current === "connectors" && (
              <div className="stack">
                <ConnectedAccounts sources={sources} connections={workspace.connections} />
              </div>
            )}
            {current === "audit" && auditLog && (
              <section className="card stack">
                <h2 className="font-semibold">Audit log</h2>
                <p className="form-note">Who changed what in {companyName}: sign-ins, team changes, connections, approvals, decisions, exports and deletions. The newest 200 are shown; Export includes all of them.</p>
                {auditLog.length === 0 ? (
                  <p className="text-sm text-muted">Nothing recorded yet.</p>
                ) : (
                  <div className="work-table-wrap">
                    <table className="work">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Who</th>
                          <th>What</th>
                          <th>On</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditLog.map((entry) => (
                          <tr key={entry.id}>
                            <td style={{ whiteSpace: "nowrap" }}>{when(entry.at)}</td>
                            <td>{entry.actorEmail ?? "HarrierStone"}</td>
                            <td>
                              {actionLabel(entry.action)}
                              {Object.keys(entry.detail).length > 0 && <span className="text-sm text-muted" style={{ display: "block" }}>{detailText(entry.detail)}</span>}
                            </td>
                            <td>{entry.target ?? ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
            {current === "data" && (
              <div className="stack">
                <section className="card stack">
                  <h2 className="font-semibold">Export</h2>
                  <p className="form-note">One JSON file with every study, tool, setting, member, open invitation and the full audit log. Connector keys are never included.</p>
                  <div className="row">
                    <a className="btn btn-ghost" href="/settings/export" download>
                      Export company data
                    </a>
                  </div>
                </section>
                {can(role, "company.delete") && (
                  <section className="card stack">
                    <h2 className="font-semibold">Delete company</h2>
                    <p className="form-note">Deletes {companyName} and everything in it for every member. HarrierStone keeps only the company name, who deleted it and when.</p>
                    <DeleteCompany name={companyName} />
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

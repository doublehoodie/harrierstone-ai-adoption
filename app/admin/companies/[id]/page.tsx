import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { AccessControl, AccountForm, CancelInvitation, InviteOwnerForm } from "@/components/admin-forms"
import { adminCompany, type CompanyDetail } from "@/lib/admin"
import { FLAG_LABEL, PLAN_LABEL, ago, percent } from "@/lib/admin-labels"
import { shortDate, todayISO } from "@/lib/dates"
import { database } from "@/lib/db"
import { formatMoney } from "@/lib/format"
import { kestrelTokenCap } from "@/lib/kestrel"
import { ROLE_LABEL } from "@/lib/permissions"
import { currentViewer } from "@/lib/session"

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ACTION_LABEL: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "invite.sent": "Invited",
  "invite.cancelled": "Cancelled an invitation",
  "invite.accepted": "Joined",
  "member.role_changed": "Changed a role",
  "member.removed": "Removed a person",
  "access.paused": "Paused access",
  "access.resumed": "Restored access",
  "account.plan_changed": "Changed the plan",
}

function actionLabel(action: string): string {
  if (ACTION_LABEL[action]) return ACTION_LABEL[action]
  const text = action.replace(/[._]/g, " ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function WeekBars({ weeks, field, label }: { weeks: CompanyDetail["weeks"]; field: "signIns" | "changes"; label: string }) {
  const top = Math.max(1, ...weeks.map((week) => week[field]))
  const total = weeks.reduce((sum, week) => sum + week[field], 0)
  return (
    <figure className="stack" style={{ margin: 0, gap: 8 }}>
      <figcaption className="row justify-between text-sm">
        <span>{label}</span>
        <span className="text-muted">{total} in 12 weeks</span>
      </figcaption>
      <div className="admin-bars" role="img" aria-label={`${label} per week, oldest first: ${weeks.map((week) => week[field]).join(", ")}`}>
        {weeks.map((week) => (
          <div key={week.start} className="admin-bar" title={`Week of ${shortDate(week.start)}: ${week[field]}`}>
            <span className={field === "changes" ? "changes" : undefined} style={{ height: `${(week[field] / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="row justify-between text-sm text-muted">
        <span>{shortDate(weeks[0].start)}</span>
        <span>This week</span>
      </div>
    </figure>
  )
}

/** One client company, for HarrierStone staff. Counts and account details; never what is inside the company. */
export default async function AdminCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await currentViewer()
  if (viewer?.kind !== "member" || !viewer.admin) notFound()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const company = await adminCompany(database(), id, todayISO(), kestrelTokenCap())
  if (!company) notFound()

  const facts = [
    { label: "Plan", value: `${PLAN_LABEL[company.account.plan]}${company.account.annualValue != null ? `, ${formatMoney(company.account.annualValue)} a year` : ""}` },
    { label: "Access", value: company.pausedAt ? `Paused ${shortDate(company.pausedAt)}` : "Active" },
    { label: "Contract", value: company.account.contractEnd ? `${company.account.contractStart ? `${shortDate(company.account.contractStart)} to ` : "Ends "}${shortDate(company.account.contractEnd)}` : "Not set" },
    { label: "People", value: `${company.activeMembers} of ${company.members} active in 30 days` },
    { label: "Last activity", value: ago(company.lastActivityAt) },
    { label: "Created", value: shortDate(company.createdAt) },
    { label: "Studies", value: `${company.studies.live} live, ${company.studies.draft} in design, ${company.studies.ended} ended` },
    { label: "Tools tracked", value: company.tools > 0 ? `${company.tools}, ${formatMoney(company.toolSpendAnnual)} a year` : "None" },
    { label: "Next renewal", value: company.nextRenewal ? shortDate(company.nextRenewal) : "None" },
    { label: "Sources connected", value: String(company.connections) },
    { label: "Assistant", value: `${company.assistantTokens.toLocaleString("en-US")} tokens, ${percent(company.assistantTokens, company.assistantCap)} of allowance` },
  ]

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <p className="text-sm">
          <Link href="/admin" className="text-muted hover:text-ink">
            Admin
          </Link>
        </p>
        <h1 className="screen-title">{company.name}</h1>
        <div className="baseline-scroll stack">
          {company.flags.length > 0 && (
            <div className="row">
              {company.flags.map((flag) => (
                <span key={flag} className="status">
                  <span className="status-dot warn" aria-hidden />
                  {FLAG_LABEL[flag]}
                </span>
              ))}
            </div>
          )}

          <section className="card stack">
            <h2 className="font-semibold">Overview</h2>
            <dl className="facts">
              {facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card stack">
            <h2 className="font-semibold">Usage</h2>
            <div className="admin-columns">
              <WeekBars weeks={company.weeks} field="signIns" label="Sign-ins" />
              <WeekBars weeks={company.weeks} field="changes" label="Changes made" />
            </div>
          </section>

          <section className="card stack">
            <h2 className="font-semibold">Account</h2>
            <p className="form-note">
              Internal to HarrierStone. The client never sees these.
              {company.account.updatedAt && ` Last changed ${shortDate(company.account.updatedAt)} by ${company.account.updatedByEmail ?? "staff"}.`}
            </p>
            <AccountForm companyId={company.id} account={company.account} />
          </section>

          <section className="card stack">
            <h2 className="font-semibold">People</h2>
            {company.people.length === 0 ? (
              <p className="text-sm text-muted">Nobody has joined yet.</p>
            ) : (
              <div className="work-table-wrap">
                <table className="work admin-table">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Role</th>
                      <th>Joined</th>
                      <th>Last sign-in</th>
                    </tr>
                  </thead>
                  <tbody>
                    {company.people.map((person) => (
                      <tr key={person.userId}>
                        <td>{person.email}</td>
                        <td>{ROLE_LABEL[person.role]}</td>
                        <td>{shortDate(person.joinedAt)}</td>
                        <td>{ago(person.lastSignInAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {company.invitations.length > 0 && (
              <>
                <h3 className="font-semibold">Waiting to join</h3>
                <div className="work-table-wrap">
                  <table className="work admin-table">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Sent</th>
                        <th>Expires</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {company.invitations.map((invite) => (
                        <tr key={invite.id}>
                          <td>{invite.email}</td>
                          <td>{ROLE_LABEL[invite.role]}</td>
                          <td>{ago(invite.createdAt)}</td>
                          <td>{shortDate(invite.expiresAt)}</td>
                          <td className="text-right">
                            <CancelInvitation companyId={company.id} invitationId={invite.id} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <h3 className="font-semibold">Invite another owner</h3>
            <p className="form-note">For when the first invitation lapsed or went to the wrong person. The owners invite everyone else.</p>
            <InviteOwnerForm companyId={company.id} />
          </section>

          <section className="card stack">
            <h2 className="font-semibold">Activity</h2>
            <p className="form-note">The newest 100 entries of this company's audit log. What a change was made to is hidden for anything inside the company.</p>
            {company.activity.length === 0 ? (
              <p className="text-sm text-muted">Nothing recorded yet.</p>
            ) : (
              <div className="work-table-wrap">
                <table className="work admin-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>What</th>
                      <th>On</th>
                    </tr>
                  </thead>
                  <tbody>
                    {company.activity.map((entry) => (
                      <tr key={entry.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{shortDate(entry.at)}</td>
                        <td>{entry.actor ?? "HarrierStone"}</td>
                        <td>{actionLabel(entry.action)}</td>
                        <td>{entry.target ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card stack">
            <h2 className="font-semibold">Access</h2>
            <AccessControl companyId={company.id} name={company.name} pausedAt={company.pausedAt} />
          </section>
        </div>
      </div>
    </div>
  )
}

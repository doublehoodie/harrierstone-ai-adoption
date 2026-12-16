import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { CreateCompanyForm } from "@/components/admin-forms"
import { SampleDataControls } from "@/components/client"
import { GuestLinkForm } from "@/components/guest-link-form"
import { adminCompanies, totalsOf, type CompanySummary, type Flag, type Plan } from "@/lib/admin"
import { FLAG_LABEL, PLAN_LABEL, ago, percent } from "@/lib/admin-labels"
import { shortDate, todayISO } from "@/lib/dates"
import { database } from "@/lib/db"
import { formatMoney } from "@/lib/format"
import { kestrelTokenCap } from "@/lib/kestrel"
import { currentViewer } from "@/lib/session"

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const FILTERS = [
  { id: "all", label: "All" },
  { id: "attention", label: "Needs a look" },
  { id: "trial", label: "Trial" },
  { id: "pilot", label: "Pilot" },
  { id: "paid", label: "Paid" },
  { id: "ended", label: "Ended" },
  { id: "paused", label: "Paused" },
] as const

const SORTS = [
  { id: "activity", label: "Last activity" },
  { id: "name", label: "Name" },
  { id: "contract", label: "Contract end" },
  { id: "value", label: "Yearly value" },
] as const

type FilterId = (typeof FILTERS)[number]["id"]
type SortId = (typeof SORTS)[number]["id"]

function matches(company: CompanySummary, filter: FilterId): boolean {
  if (filter === "all") return true
  if (filter === "attention") return company.flags.length > 0
  if (filter === "paused") return company.pausedAt != null
  return company.account.plan === (filter as Plan)
}

function compare(sort: SortId): (a: CompanySummary, b: CompanySummary) => number {
  if (sort === "name") return (a, b) => a.name.localeCompare(b.name)
  if (sort === "contract") return (a, b) => (a.account.contractEnd ?? "9999").localeCompare(b.account.contractEnd ?? "9999")
  if (sort === "value") return (a, b) => (b.account.annualValue ?? -1) - (a.account.annualValue ?? -1)
  return (a, b) => (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "")
}

function Flags({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) return <span className="text-muted">None</span>
  return (
    <span className="stack" style={{ gap: 4 }}>
      {flags.map((flag) => (
        <span key={flag} className="status">
          <span className="status-dot warn" aria-hidden />
          {FLAG_LABEL[flag]}
        </span>
      ))}
    </span>
  )
}

/** HarrierStone staff only. Counts and account details for every client; never what is inside a company. */
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ filter?: string; sort?: string }> }) {
  const viewer = await currentViewer()
  if (viewer?.kind !== "member" || !viewer.admin) notFound()
  const params = await searchParams
  const filter: FilterId = FILTERS.find((item) => item.id === params.filter)?.id ?? "all"
  const sort: SortId = SORTS.find((item) => item.id === params.sort)?.id ?? "activity"
  const today = todayISO()
  const all = await adminCompanies(database(), today, kestrelTokenCap())
  const totals = totalsOf(all)
  const shown = all.filter((company) => matches(company, filter)).sort(compare(sort))
  const href = (next: { filter?: FilterId; sort?: SortId }) => {
    const query = new URLSearchParams()
    const f = next.filter ?? filter
    const s = next.sort ?? sort
    if (f !== "all") query.set("filter", f)
    if (s !== "activity") query.set("sort", s)
    const text = query.toString()
    return text ? `/admin?${text}` : "/admin"
  }

  const stats = [
    { label: "Client companies", value: String(totals.companies) },
    { label: "People active, last 30 days", value: String(totals.activeMembers) },
    { label: "Live studies", value: String(totals.liveStudies) },
    { label: "Open invitations", value: String(totals.openInvitations) },
    { label: "Contracts ending in 60 days", value: String(totals.endingSoon) },
    { label: "Assistant tokens used", value: totals.assistantTokens.toLocaleString("en-US") },
  ]

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <h1 className="screen-title">Admin</h1>
        <div className="baseline-scroll stack">
          <div className="stat-grid admin-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="stat">
                <p className="text-sm text-muted">{stat.label}</p>
                <p className="stat-value">{stat.value}</p>
              </div>
            ))}
          </div>

          <section className="card stack">
            <div className="row justify-between">
              <h2 className="font-semibold">Clients</h2>
              <div className="row text-sm">
                <span className="text-muted">Sort</span>
                {SORTS.map((item) => (
                  <Link key={item.id} href={href({ sort: item.id })} className={item.id === sort ? "admin-chip active" : "admin-chip"} aria-current={item.id === sort ? "true" : undefined}>
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
            <div className="row text-sm">
              {FILTERS.map((item) => {
                const count = all.filter((company) => matches(company, item.id)).length
                return (
                  <Link key={item.id} href={href({ filter: item.id })} className={item.id === filter ? "admin-chip active" : "admin-chip"} aria-current={item.id === filter ? "true" : undefined}>
                    {item.label} {count}
                  </Link>
                )
              })}
            </div>
            {shown.length === 0 ? (
              <p className="text-sm text-muted">{all.length === 0 ? "No client companies yet. Create one below." : "No companies match this filter."}</p>
            ) : (
              <div className="work-table-wrap">
                <table className="work admin-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Plan</th>
                      <th>People</th>
                      <th>Last activity</th>
                      <th>Studies</th>
                      <th>Tools tracked</th>
                      <th>Sources</th>
                      <th>Assistant</th>
                      <th>Contract</th>
                      <th>Needs a look</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((company) => (
                      <tr key={company.id}>
                        <td>
                          <Link href={`/admin/companies/${company.id}`}>{company.name}</Link>
                          <span className="text-sm text-muted" style={{ display: "block" }}>
                            {company.owners.length > 0 ? company.owners.join(", ") : "No owner yet"}
                          </span>
                        </td>
                        <td>
                          {PLAN_LABEL[company.account.plan]}
                          {company.account.annualValue != null && <span className="text-sm text-muted" style={{ display: "block" }}>{formatMoney(company.account.annualValue)} a year</span>}
                        </td>
                        <td>
                          {company.activeMembers} of {company.members} active
                          {company.openInvitations > 0 && <span className="text-sm text-muted" style={{ display: "block" }}>{company.openInvitations} invited</span>}
                        </td>
                        <td>{ago(company.lastActivityAt)}</td>
                        <td>
                          {company.studies.live} live
                          <span className="text-sm text-muted" style={{ display: "block" }}>{company.studies.total} in all</span>
                        </td>
                        <td>
                          {company.tools}
                          {company.tools > 0 && <span className="text-sm text-muted" style={{ display: "block" }}>{formatMoney(company.toolSpendAnnual)} a year</span>}
                          {company.nextRenewal && <span className="text-sm text-muted" style={{ display: "block" }}>Next renewal {shortDate(company.nextRenewal)}</span>}
                        </td>
                        <td>{company.connections}</td>
                        <td>{percent(company.assistantTokens, company.assistantCap)}</td>
                        <td>{company.account.contractEnd ? `Ends ${shortDate(company.account.contractEnd)}` : <span className="text-muted">Not set</span>}</td>
                        <td>
                          <Flags flags={company.flags} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="form-note">Counts only. Staff see how each client uses HarrierStone, never their studies, tools, results or team data.</p>
          </section>

          <div className="admin-columns">
            <section className="card stack">
              <h2 className="font-semibold">New client company</h2>
              <p className="form-note">Creates an empty company on a trial plan and invites its first owner. The owner invites the rest of their team.</p>
              <CreateCompanyForm />
            </section>
            <div className="stack">
              <section className="card stack">
                <h2 className="font-semibold">Guest link</h2>
                <p className="form-note">For demos. A guest sees only the Sample company, read-only. The link carries the name and the expiry; it is not stored.</p>
                <GuestLinkForm />
              </section>
              <section className="card stack">
                <h2 className="font-semibold">Sample data</h2>
                <SampleDataControls />
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

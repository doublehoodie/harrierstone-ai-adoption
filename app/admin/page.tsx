import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { CreateCompanyForm, InviteOwnerForm } from "@/components/admin-forms"
import { SampleDataControls } from "@/components/client"
import { GuestLinkForm } from "@/components/guest-link-form"
import { database } from "@/lib/db"
import { allCompanies } from "@/lib/repo"
import { currentViewer } from "@/lib/session"

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** HarrierStone staff only. Shows company names and member counts, never company data. */
export default async function AdminPage() {
  const viewer = await currentViewer()
  if (viewer?.kind !== "member" || !viewer.admin) notFound()
  const companies = await allCompanies(database())

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner stack">
        <h1 className="screen-title">Admin</h1>
        <section className="card stack">
          <h2 className="font-semibold">New client company</h2>
          <p className="form-note">Creates an empty company and invites its first owner. The owner invites the rest of their team.</p>
          <CreateCompanyForm />
        </section>
        <section className="card stack">
          <h2 className="font-semibold">Companies</h2>
          <div className="work-table-wrap">
            <table className="work">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Members</th>
                  <th>Created</th>
                  <th>Another owner</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <tr key={company.id}>
                    <td>{company.name}</td>
                    <td>{company.members}</td>
                    <td>{new Date(company.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</td>
                    <td>
                      <InviteOwnerForm companyId={company.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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
  )
}

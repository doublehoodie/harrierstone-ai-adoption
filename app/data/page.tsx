import { DataUpload, FileDrops, RollBackUpload, UploadErrors } from "@/components/data-upload"
import type { Source } from "@/db/schema"
import { listUploads, mappedSources, type UploadRecord } from "@/lib/data-repo"
import { listDropLinks } from "@/lib/drop"
import { shortDate } from "@/lib/dates"
import { SOURCE_ORDER, SOURCE_SPECS, isSource } from "@/lib/ingest"
import { can, deniedMessage } from "@/lib/permissions"
import { asMember, currentAccess, getWorkspace } from "@/lib/store"

function uploadedAt(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  return `${shortDate(iso)}, ${time}`
}

function savedLine(upload: UploadRecord): string {
  if (upload.source === "roster") {
    const teams = Number(upload.detail.teams ?? 0)
    return `${teams} ${teams === 1 ? "team" : "teams"}`
  }
  return `${upload.factsSaved.toLocaleString("en-US")} values`
}

/** Files that feed the studies: upload, map, check, save, and roll back. */
export default async function DataPage({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const params = await searchParams
  const access = await currentAccess()
  const initial: Source = params.source && isSource(params.source) ? params.source : "roster"
  const owner = !access.sample && can(access.role, "company.connections")
  const [workspace, history, drops] = await Promise.all([
    getWorkspace(),
    access.sample ? Promise.resolve([]) : asMember((tx, companyId) => listUploads(tx, companyId)),
    owner ? asMember(async (tx, companyId) => ({ links: await listDropLinks(tx, companyId), mapped: await mappedSources(tx, companyId) })) : Promise.resolve(null),
  ])
  const dropLabel = new Map((drops?.links ?? []).map((link) => [link.id, link.label]))
  const readOnly = access.sample ? "The Sample company is read-only. Its studies already hold their data. Switch to your company to upload files." : can(access.role, "data.upload") ? null : deniedMessage(access.role)
  const mayDownload = !access.sample && can(access.role, "data.upload")
  const teams = workspace.teams.length

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
        <h1 className="screen-title">Data</h1>
        <div className="baseline-scroll stack">
          <p className="text-sm text-muted">
            {access.sample
              ? "Files from systems without a connector come in here."
              : teams === 0
                ? "Start with your roster, so other files can name your teams."
                : `Your roster has ${teams} ${teams === 1 ? "team" : "teams"}. Files from systems without a connector come in here.`}
          </p>

          <DataUpload initialSource={initial} readOnly={readOnly} />

          {drops && <FileDrops links={drops.links} mapped={drops.mapped} />}

          <section className="card stack">
            <h2 className="font-semibold">Upload history</h2>
            {history.length === 0 ? (
              <p className="text-sm text-muted">No files uploaded yet. Upload your roster first.</p>
            ) : (
              <div className="work-table-wrap">
                <table className="work admin-table">
                  <thead>
                    <tr>
                      <th>Uploaded</th>
                      <th>Kind</th>
                      <th>File</th>
                      <th>Rows read</th>
                      <th>Saved</th>
                      <th>By</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((upload) => (
                      <tr key={upload.id}>
                        <td>{uploadedAt(upload.createdAt)}</td>
                        <td>
                          {SOURCE_SPECS[upload.source].label}
                          <span className="text-sm text-muted" style={{ display: "block" }}>
                            {upload.via === "drop" ? `File drop${upload.dropLinkId && dropLabel.has(upload.dropLinkId) ? `: ${dropLabel.get(upload.dropLinkId)}` : ""}` : "Data page"}
                          </span>
                        </td>
                        <td>
                          {mayDownload && upload.storagePath ? <a href={`/data/uploads/${upload.id}`}>{upload.fileName}</a> : upload.fileName}
                          {!upload.storagePath && (
                            <span className="text-sm text-muted" style={{ display: "block" }}>
                              {upload.originalDeletedAt
                                ? "Original deleted after 90 days. Its values stay."
                                : upload.status === "failed"
                                  ? "The original file wasn't kept."
                                  : "Team totals only. One row per person, so the file wasn't kept."}
                            </span>
                          )}
                        </td>
                        <td>{upload.rowsRead.toLocaleString("en-US")}</td>
                        <td>{upload.status === "failed" ? "Nothing" : savedLine(upload)}</td>
                        <td>{upload.uploadedByEmail ?? "Unknown"}</td>
                        <td>
                          <span className="status">
                            <span className={upload.status === "failed" ? "status-dot warn" : upload.rolledBackAt ? "status-dot neutral" : "status-dot good"} aria-hidden />
                            {upload.status === "failed" ? "Failed checks" : upload.rolledBackAt ? "Rolled back" : "In use"}
                          </span>
                          {upload.status === "failed" && <UploadErrors errors={upload.errors} />}
                          {upload.rolledBackAt && (
                            <span className="text-sm text-muted" style={{ display: "block" }}>
                              {shortDate(upload.rolledBackAt)}
                              {upload.rolledBackByEmail ? ` by ${upload.rolledBackByEmail}` : ""}
                            </span>
                          )}
                        </td>
                        <td>{!upload.rolledBackAt && upload.status === "saved" && <RollBackUpload id={upload.id} fileName={upload.fileName} source={upload.source} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card stack">
            <h2 className="font-semibold">Templates</h2>
            <p className="text-sm text-muted">Column names only. Use team totals, one row per week and team. Your own export works too: map its columns when you upload it.</p>
            <div className="work-table-wrap">
              <table className="work admin-table">
                <tbody>
                  {SOURCE_ORDER.map((source) => (
                    <tr key={source}>
                      <td>{SOURCE_SPECS[source].label}</td>
                      <td className="text-muted">{SOURCE_SPECS[source].summary}</td>
                      <td>
                        <a href={`/data/templates/${source}.csv`}>CSV</a>
                      </td>
                      <td>
                        <a href={`/data/templates/${source}.xlsx`}>Excel</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

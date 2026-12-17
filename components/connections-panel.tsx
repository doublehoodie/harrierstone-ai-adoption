"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  connectSourceAction,
  createConnectLinkAction,
  disconnectAction,
  revokeConnectLinkAction,
  saveConnectionSettingsAction,
  syncNowAction,
} from "@/app/connection-actions"
import { ConfirmDialog } from "@/components/confirm-dialog"

/*
 * Live connections on the Data page: what is connected and how its syncs went, and for owners the controls to
 * connect, match projects or groups to teams, sync, disconnect, or send someone a single-use link to connect.
 * Times arrive formatted from the server, so the page reads the same on both sides.
 */

export interface AvailableConnector {
  id: string
  name: string
  vendor: string
  keyName: string
  setup: string[]
  permissions: string[]
  /** Connected by installing HarrierStone's app on the system, not by pasting a key. */
  app: boolean
}

export interface ConnectionRow {
  id: string
  name: string
  label: string
  keyHint: string | null
  /** Connected by installing HarrierStone's app; disconnecting removes it. */
  app: boolean
  failing: boolean
  health: string
  lastError: string | null
  connected: string
  tool: string
  teamByProject: Record<string, string>
  projects: { id: string; name: string }[]
  /** What the system calls its groups: project, workspace, group. */
  groupOne: string
  groupMany: string
  matchNote: string
}

export interface SyncLogRow {
  id: number
  when: string
  name: string
  weeks: string
  saved: string
  status: "running" | "saved" | "failed"
  error: string | null
  notes: string[]
}

export interface InviteRow {
  id: string
  name: string
  recipient: string
  expires: string
}

export function ConnectionsPanel({
  available,
  connections,
  runs,
  invites,
  teams,
  notice,
  owner,
  canInvite,
}: {
  available: AvailableConnector[]
  connections: ConnectionRow[]
  runs: SyncLogRow[]
  invites: InviteRow[]
  teams: string[]
  /** The answer from an app install, shown once on the way back. */
  notice: { ok: boolean; message: string } | null
  owner: boolean
  canInvite: boolean
}) {
  return (
    <section className="card stack" id="connections">
      <div className="stack" style={{ gap: 4 }}>
        <h2 className="font-semibold">Connections</h2>
        <p className="text-sm text-muted">
          Systems HarrierStone reads on its own, once a day. Each sync saves like an upload: it shows in the upload history and can be rolled back.
        </p>
      </div>
      {notice && (
        <p className={notice.ok ? "text-sm" : "text-sm form-error"} role={notice.ok ? "status" : "alert"}>
          {notice.message}
        </p>
      )}
      {connections.length === 0 && available.length === 0 && <p className="text-sm text-muted">Every connector HarrierStone offers is connected.</p>}
      {connections.map((connection) => (
        <ConnectionCard key={connection.id} connection={connection} teams={teams} owner={owner} />
      ))}
      {available.map((connector) => (
        <NewConnection key={connector.id} connector={connector} owner={owner} canInvite={canInvite} />
      ))}
      {invites.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="font-semibold text-sm">Links waiting to be used</h3>
          <div className="work-table-wrap">
            <table className="work admin-table">
              <thead>
                <tr>
                  <th>Connector</th>
                  <th>Sent to</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invites.map((invite) => (
                  <tr key={invite.id}>
                    <td>{invite.name}</td>
                    <td>{invite.recipient}</td>
                    <td>{invite.expires}</td>
                    <td>{canInvite && <RevokeConnectLink id={invite.id} name={invite.name} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {runs.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="font-semibold text-sm">Sync log</h3>
          <div className="work-table-wrap">
            <table className="work admin-table">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Connection</th>
                  <th>Weeks</th>
                  <th>Saved</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td>{run.when}</td>
                    <td>{run.name}</td>
                    <td>{run.weeks}</td>
                    <td>{run.saved}</td>
                    <td>
                      <span className="status">
                        <span className={run.status === "failed" ? "status-dot warn" : run.status === "running" ? "status-dot neutral" : "status-dot good"} aria-hidden />
                        {run.status === "failed" ? "Failed" : run.status === "running" ? "Running" : "Saved"}
                      </span>
                      {run.error && <span className="text-sm text-muted" style={{ display: "block" }}>{run.error}</span>}
                      {run.notes.map((note) => (
                        <span key={note} className="text-sm text-muted" style={{ display: "block" }}>
                          {note}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}

function ConnectionCard({ connection, teams, owner }: { connection: ConnectionRow; teams: string[]; owner: boolean }) {
  const router = useRouter()
  const [tool, setTool] = useState(connection.tool)
  const [mapping, setMapping] = useState<Record<string, string>>(connection.teamByProject)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  function run(work: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) {
    setMessage(null)
    startTransition(async () => {
      const result = await work()
      setMessage(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error })
      router.refresh()
    })
  }

  return (
    <div className="data-section stack">
      <div className="row justify-between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="stack" style={{ gap: 4 }}>
          <p className="font-semibold">{connection.name}</p>
          <p className="text-sm">
            <span className="status">
              <span className={connection.failing || connection.lastError ? "status-dot warn" : "status-dot good"} aria-hidden />
              {connection.health}
            </span>
          </p>
          <p className="text-sm text-muted">
            {connection.label}
            {connection.keyHint ? `, key ending ${connection.keyHint}` : ""}. {connection.connected}
          </p>
        </div>
        {owner && (
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => syncNowAction(connection.id))}>
              {pending ? "Syncing…" : "Sync now"}
            </button>
            <DisconnectConnection id={connection.id} name={connection.name} app={connection.app} />
          </div>
        )}
      </div>
      {message && (
        <p className={message.ok ? "text-sm" : "text-sm form-error"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      {owner && (
        <details>
          <summary className="text-sm">Match {connection.groupMany} to teams</summary>
          <form
            className="stack"
            style={{ marginTop: 12 }}
            onSubmit={(event) => {
              event.preventDefault()
              run(() => saveConnectionSettingsAction(connection.id, tool, mapping))
            }}
          >
            <label className="field">
              <span>Tool name</span>
              <input className="input" value={tool} maxLength={80} disabled={pending} onChange={(event) => setTool(event.target.value)} />
            </label>
            <p className="form-note">Studies of a tool by this name read these values. Use the name your studies use.</p>
            {connection.projects.length === 0 ? (
              <p className="text-sm text-muted">The account has no {connection.groupMany} yet.</p>
            ) : (
              <div className="work-table-wrap">
                <table className="work admin-table">
                  <thead>
                    <tr>
                      <th>{connection.groupOne.charAt(0).toUpperCase() + connection.groupOne.slice(1)}</th>
                      <th>Team</th>
                    </tr>
                  </thead>
                  <tbody>
                    {connection.projects.map((project) => (
                      <tr key={project.id}>
                        <td>{project.name}</td>
                        <td>
                          <select
                            className="input"
                            value={mapping[project.id] ?? ""}
                            disabled={pending}
                            onChange={(event) => setMapping((current) => ({ ...current, [project.id]: event.target.value }))}
                          >
                            <option value="">Company-wide, not one team</option>
                            {teams.map((team) => (
                              <option key={team} value={team}>
                                {team}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="form-note">{connection.matchNote}</p>
            <div>
              <button type="submit" className="btn" disabled={pending}>
                Save and sync again
              </button>
            </div>
          </form>
        </details>
      )}
    </div>
  )
}

function NewConnection({ connector, owner, canInvite }: { connector: AvailableConnector; owner: boolean; canInvite: boolean }) {
  const router = useRouter()
  const [key, setKey] = useState("")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  if (!owner && !canInvite) {
    return <p className="text-sm text-muted">{connector.name} isn&apos;t connected. An owner can connect it here.</p>
  }
  return (
    <div className="data-section stack">
      <p className="font-semibold">{connector.name}</p>
      <ol className="data-steps">
        {connector.setup.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <ul className="data-steps text-muted">
        {connector.permissions.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {owner && connector.app && (
        <div>
          <a className="btn" href="/api/github/install">
            Install on {connector.vendor}
          </a>
        </div>
      )}
      {owner && !connector.app && (
        <form
          className="data-upload-row"
          onSubmit={(event) => {
            event.preventDefault()
            setMessage(null)
            startTransition(async () => {
              const result = await connectSourceAction(connector.id, key)
              setMessage(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error })
              if (result.ok) setKey("")
              router.refresh()
            })
          }}
        >
          <label className="field">
            <span>{connector.keyName}</span>
            <input className="input" type="password" autoComplete="off" value={key} disabled={pending} onChange={(event) => setKey(event.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={pending || key.trim().length === 0}>
            {pending ? "Connecting…" : `Connect ${connector.name}`}
          </button>
        </form>
      )}
      {message && (
        <p className={message.ok ? "text-sm" : "text-sm form-error"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      {canInvite && (
        <details>
          <summary className="text-sm">Ask someone else to connect</summary>
          <form
            className="data-upload-row"
            style={{ marginTop: 12 }}
            onSubmit={(event) => {
              event.preventDefault()
              setMessage(null)
              setCopied(false)
              startTransition(async () => {
                const result = await createConnectLinkAction(connector.id, name, email)
                if (!result.ok) {
                  setMessage({ ok: false, text: result.error })
                  return
                }
                setLink(result.url)
                router.refresh()
              })
            }}
          >
            <label className="field">
              <span>Their name</span>
              <input className="input" value={name} disabled={pending} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="field">
              <span>Their email</span>
              <input className="input" type="email" value={email} disabled={pending} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <button type="submit" className="btn btn-ghost" disabled={pending}>
              Make link
            </button>
          </form>
          {link && (
            <div className="stack" style={{ marginTop: 12 }}>
              <p className="text-sm">
                Send this link to {name.trim() || "them"} yourself. It works once, for a week, and connects only {connector.name}. It isn&apos;t shown again.
              </p>
              <code className="data-code">{link}</code>
              <div className="row">
                <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>
                  {copied ? "Copied" : "Copy link"}
                </button>
                <button type="button" className="btn-text" onClick={() => setLink(null)}>
                  Hide link
                </button>
              </div>
            </div>
          )}
        </details>
      )}
    </div>
  )
}

function DisconnectConnection({ id, name, app }: { id: string; name: string; app: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <>
      <button type="button" className="btn-text" onClick={() => setOpen(true)}>
        Disconnect
      </button>
      {open && (
        <ConfirmDialog
          title={`Disconnect ${name}?`}
          confirmLabel="Disconnect"
          pending={pending}
          error={error}
          onCancel={() => {
            setOpen(false)
            setError(null)
          }}
          onConfirm={() =>
            startTransition(async () => {
              const result = await disconnectAction(id)
              if (!result.ok) {
                setError(result.error)
                return
              }
              setOpen(false)
              router.refresh()
            })
          }
        >
          <p>
            {app
              ? "HarrierStone removes its app from the organization now and stops syncing."
              : "HarrierStone deletes the stored key now and stops syncing."}{" "}
            Values already saved stay in use; roll them back in the upload history if you don&apos;t want them.
          </p>
          <p>This can&apos;t be undone. {app ? "Install the app again to resume." : "Connect again with a new key to resume."}</p>
        </ConfirmDialog>
      )}
    </>
  )
}

function RevokeConnectLink({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <>
      <button type="button" className="btn-text" onClick={() => setOpen(true)}>
        Revoke
      </button>
      {open && (
        <ConfirmDialog
          title={`Revoke the ${name} link?`}
          confirmLabel="Revoke link"
          pending={pending}
          error={error}
          onCancel={() => {
            setOpen(false)
            setError(null)
          }}
          onConfirm={() =>
            startTransition(async () => {
              const result = await revokeConnectLinkAction(id)
              if (!result.ok) {
                setError(result.error)
                return
              }
              setOpen(false)
              router.refresh()
            })
          }
        >
          <p>The link stops working. Make a new one if they still need to connect.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

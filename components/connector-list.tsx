"use client"

import { useState, useTransition } from "react"
import { setAllConnections, setConnection } from "@/app/actions"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { Icon, sourceIcon } from "@/components/icon"
import { InfoButton } from "@/components/info-button"
import { SOURCE_GROUPS, uploadAnchor, type SourceAdapter } from "@/lib/connectors"
import { liveAdapter } from "@/lib/connector/registry"
import type { Connection } from "@/lib/workspace"

export function ConnectedAccounts({
  sources,
  connections,
}: {
  sources: SourceAdapter[]
  connections: Record<string, Connection>
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const live = sources.filter((source) => connections[source.id]?.connected)
  const [target, setTarget] = useState<SourceAdapter | null>(null)
  return (
    <div className="stack">
      {error && <p className="form-error">{error}</p>}
      {live.length === 0 && <p className="text-sm text-muted">No accounts connected.</p>}
      <ul className="connector-list">
        {live.map((source) => (
          <li key={source.id} className="connector-row">
            <div className="connector-main">
              <span className="connector-name">{source.name}</span>
              {connections[source.id]?.address && <span className="connector-note">{connections[source.id]?.address}</span>}
            </div>
            <div className="connector-actions">
              {liveAdapter(source.id) && connections[source.id]?.health ? (
                <a className="btn btn-ghost" href="/data">
                  Manage on the Data page
                </a>
              ) : (
                <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setTarget(source)}>
                  Disconnect
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {target && (
        <DisconnectDialog
          target={target}
          pending={pending}
          onCancel={() => setTarget(null)}
          onConfirm={() =>
            start(async () => {
              const result = await setConnection(target.id, false)
              if (!result.ok) setError(result.error ?? "That did not save.")
              setTarget(null)
            })
          }
        />
      )}
    </div>
  )
}

export function ConnectorList({
  sources,
  connections,
  bulk = false,
  fileLink = false,
}: {
  sources: SourceAdapter[]
  connections: Record<string, Connection>
  bulk?: boolean
  fileLink?: boolean
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [target, setTarget] = useState<SourceAdapter | "all" | null>(null)
  const live = sources.filter((source) => source.mode === "unconfigured")
  const onCount = live.filter((source) => connections[source.id]?.connected).length

  function run(work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null)
    start(async () => {
      const result = await work()
      if (!result.ok) setError(result.error ?? "That did not save.")
      setTarget(null)
    })
  }

  return (
    <div className="stack">
      <div className="row justify-between">
        <p className="row text-sm text-muted">
          {onCount} of {live.length} connected
          <InfoButton label="Connections" lines={["A connection records the source account.", "Email and user ids are dropped.", "A week that already exists is replaced."]} />
        </p>
        {bulk && (
          <div className="row">
            <button type="button" className="btn" disabled={pending || onCount === live.length} onClick={() => run(() => setAllConnections(true))}>
              Connect remaining
            </button>
            <button type="button" className="btn btn-ghost" disabled={pending || onCount === 0} onClick={() => setTarget("all")}>
              Disconnect all
            </button>
          </div>
        )}
      </div>
      {error && <p className="form-error">{error}</p>}
      {SOURCE_GROUPS.map((group) => {
        const rows = live.filter((source) => source.category === group.id)
        if (rows.length === 0) return null
        return (
          <section key={group.id} className="connector-group">
            <h2 className="connector-group-title">{group.label}</h2>
            <ul className="connector-list">
              {rows.map((source) => {
                const connection = connections[source.id]
                const connected = connection?.connected === true
                const expanded = open === source.id
                return (
                  <li key={source.id} className={expanded ? "connector-row open" : "connector-row"}>
                    <button type="button" className="connector-main" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : source.id)}>
                      <span className="connector-icon">
                        <Icon name={sourceIcon(source.id)} />
                      </span>
                      <span className="min-w-0">
                        <span className="connector-name">{source.name}</span>
                        <span className="connector-note">{source.note}</span>
                      </span>
                      <span className="status">
                        <span className={connected ? "status-dot good" : "status-dot"} />
                        {connected ? "Connected" : "Not connected"}
                      </span>
                    </button>
                    <div className="connector-actions">
                      {connected ? (
                        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setTarget(source)}>
                          Disconnect
                        </button>
                      ) : (
                        <button type="button" className="btn" disabled={pending} onClick={() => setOpen(source.id)}>
                          Connect
                        </button>
                      )}
                    </div>
                    {expanded && (
                      <div className="connector-detail">
                        <p>{source.access}</p>
                        <p>Stored as {source.writes}</p>
                        {connection?.address && <p>Server address recorded: {connection.address}</p>}
                        {source.id === "mcp" && !connected && <McpAddress disabled={pending} onConnect={(address) => run(() => setConnection("mcp", true, address))} />}
                        {source.id !== "mcp" && !connected && (
                          <button type="button" className="btn" disabled={pending} onClick={() => run(() => setConnection(source.id, true))}>
                            Connect {source.name}
                          </button>
                        )}
                        {fileLink && (
                          <a className="text-link" href={uploadAnchor(source.category === "mcp" || source.category === "existing" ? "outcomes" : source.category)}>
                            <Icon name="upload" size={14} /> Use a file on this rollout
                          </a>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {target && (
        <DisconnectDialog
          target={target}
          pending={pending}
          onCancel={() => setTarget(null)}
          onConfirm={() => {
            const chosen = target
            run(() => (chosen === "all" ? setAllConnections(false) : setConnection(chosen.id, false)))
          }}
        />
      )}
    </div>
  )
}

function DisconnectDialog({ target, pending, onCancel, onConfirm }: { target: { name: string } | "all"; pending: boolean; onCancel: () => void; onConfirm: () => void }) {
  const all = target === "all"
  return (
    <ConfirmDialog
      title={all ? "Disconnect all accounts?" : `Disconnect ${target.name}?`}
      confirmLabel={all ? "Disconnect all" : "Disconnect"}
      pending={pending}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>{all ? "New data stops coming in from every connected account." : `New data stops coming in from ${target.name}.`} Weeks already recorded stay in your studies.</p>
      <p className="text-muted">You can connect again later.</p>
    </ConfirmDialog>
  )
}

function McpAddress({ disabled, onConnect }: { disabled: boolean; onConnect: (address: string) => void }) {
  const [address, setAddress] = useState("")
  return (
    <div className="stack">
      <label className="field">
        <span>Server address</span>
        <input className="input" type="url" value={address} placeholder="https://mcp.example.com" onChange={(event) => setAddress(event.target.value)} />
      </label>
      <button type="button" className="btn" disabled={disabled || address.trim().length === 0} onClick={() => onConnect(address.trim())}>
        Connect MCP server
      </button>
    </div>
  )
}

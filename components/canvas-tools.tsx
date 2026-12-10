"use client"

import { Handle, Position } from "@xyflow/react"
import { useState } from "react"
import { saveInspector } from "@/app/actions"
import { sourceChoices, sourceValue } from "@/lib/node-source"
import { teamSlots } from "@/lib/org"
import type { CanvasGroup, ChainNode, Study } from "@/lib/types"

export function CanvasToolbar({
  onGroup,
  groupDisabled,
  onDuplicate,
  onDelete,
  onAlign,
  onMerge,
  showMerge,
}: {
  onGroup: () => void
  groupDisabled: boolean
  onDuplicate: () => void
  onDelete: () => void
  onAlign: (mode: "left" | "top" | "distribute") => void
  onMerge: () => void
  showMerge: boolean
}) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Selection">
      <button type="button" aria-disabled={groupDisabled} className={groupDisabled ? "is-disabled" : undefined} onClick={onGroup}>
        Group
      </button>
      <button type="button" onClick={onDuplicate}>Duplicate</button>
      <button type="button" onClick={onDelete}>Delete</button>
      <button type="button" onClick={() => onAlign("left")}>Align left</button>
      <button type="button" onClick={() => onAlign("top")}>Align top</button>
      <button type="button" onClick={() => onAlign("distribute")}>Distribute</button>
      {showMerge && <button type="button" onClick={onMerge}>Merge</button>}
    </div>
  )
}

export function GroupInspector({
  study,
  group,
  pending,
  onSplit,
}: {
  study: Study
  group: CanvasGroup
  pending: boolean
  onSplit: () => void
}) {
  const [note, setNote] = useState<string | null>(null)
  const members = group.childIds.flatMap((id) => {
    const node = study.graph.nodes.find((item) => item.id === id)
    return node ? [node] : []
  })
  const locked = study.design.locked

  async function save(nodeId: string, field: string, value: string) {
    const result = await saveInspector(study.id, nodeId, field, value)
    setNote(result.ok ? null : result.error)
  }

  return (
    <div className="inspector stack">
      <header className="stack" style={{ gap: "0.2rem" }}>
        <p className="font-semibold">{group.title}</p>
        <p className="text-sm text-muted">{members.length === 1 ? "1 block" : `${members.length} blocks`}</p>
      </header>
      {members.length >= 2 && !locked && (
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={onSplit}>
          Split
        </button>
      )}
      {members.length === 0 && <p className="text-sm text-muted">Nothing in this group yet.</p>}
      {members.length > 0 && group.kind === "people" && (
        <table className="group-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>People</th>
              <th>Rollout</th>
            </tr>
          </thead>
          <tbody>
            {members.map((node) => (
              <tr key={node.id}>
                <td>
                  <input className="input" defaultValue={node.title} disabled={pending} onBlur={(event) => void save(node.id, "title", event.target.value)} />
                </td>
                <td>
                  <input className="input" type="number" defaultValue={node.headcount ?? 0} disabled={pending || locked || node.worker === "agent"} onBlur={(event) => void save(node.id, "headcount", event.target.value)} />
                </td>
                <td>
                  <select className="input" defaultValue={node.arm === "control" ? "control" : "treatment"} disabled={pending || locked || node.worker === "agent"} onChange={(event) => void save(node.id, "arm", event.target.value)}>
                    <option value="treatment">Gets it first</option>
                    <option value="control">Waits</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {members.length > 0 && group.kind === "use" && (
        <table className="group-table">
          <thead>
            <tr>
              <th>Team</th>
              <th>Target</th>
            </tr>
          </thead>
          <tbody>
            {members.map((node) => (
              <tr key={node.id}>
                <td>{node.title}</td>
                <td>
                  <input
                    className="input"
                    type="number"
                    defaultValue={Math.round((node.threshold?.share ?? study.useThreshold.share) * 100)}
                    disabled={pending || locked}
                    onBlur={(event) => void save(node.id, "useShare", event.target.value)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {members.length > 0 && group.kind === "outcome" && (
        <table className="group-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Main</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {members.map((node) => (
              <tr key={node.id}>
                <td>
                  <input className="input" defaultValue={node.title} disabled={pending} onBlur={(event) => void save(node.id, "title", event.target.value)} />
                </td>
                <td>
                  <select className="input" defaultValue={node.metricId === study.primaryMetricId ? "yes" : "no"} disabled={pending || locked} onChange={(event) => void save(node.id, "primary", event.target.value)}>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </td>
                <td>
                  <select className="input" defaultValue={sourceValue(node.source)} disabled={pending} onChange={(event) => void save(node.id, "source", event.target.value)}>
                    <option value="">None</option>
                    {sourceChoices("outcome").map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.label}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {members.length > 0 && group.kind !== "people" && group.kind !== "use" && group.kind !== "outcome" && (
        <ul className="stack">
          {members.map((node) => (
            <li key={node.id}>{node.title}</li>
          ))}
        </ul>
      )}
      {note && <p className="text-sm">{note}</p>}
    </div>
  )
}

export function SplitBar({ onSplit }: { onSplit: () => void }) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="People group">
      <button type="button" onClick={onSplit}>Split</button>
    </div>
  )
}

export function GroupFrame({
  data,
}: {
  data: {
    title: string
    summary: string
    collapsed: boolean
    builtin: boolean
    addTeams: boolean
    pending: boolean
    onRename: (title: string) => void
    onToggle: () => void
    onUngroup: () => void
    onSample: () => void
    onFile: (csv: string) => void
  }
}) {
  const [title, setTitle] = useState(data.title)
  const [menu, setMenu] = useState(false)
  return (
    <div className="canvas-frame">
      <Handle type="target" position={Position.Left} className="studio-handle" />
      <div className="canvas-frame-head">
        <input
          className="canvas-frame-name"
          aria-label="Group name"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            if (title.trim() && title.trim() !== data.title) data.onRename(title)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur()
          }}
          onPointerDown={(event) => event.stopPropagation()}
        />
        <button type="button" aria-label={data.collapsed ? "Expand" : "Collapse"} onClick={data.onToggle}>
          {data.collapsed ? "Expand" : "Collapse"}
        </button>
        {!data.builtin && (
          <button type="button" onClick={data.onUngroup}>
            Ungroup
          </button>
        )}
      </div>
      <p className="canvas-frame-summary">{data.summary}</p>
      {data.addTeams && (
        <div className="canvas-add">
          <button type="button" onClick={() => setMenu((open) => !open)}>
            Add teams
          </button>
          {menu && (
            <div className="canvas-add-menu" role="menu">
              <label>
                From a file
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  disabled={data.pending}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ""
                    if (!file) return
                    void file.text().then((csv) => {
                      setMenu(false)
                      data.onFile(csv)
                    })
                  }}
                />
              </label>
              <button
                type="button"
                disabled={data.pending}
                onClick={() => {
                  setMenu(false)
                  data.onSample()
                }}
              >
                Sample teams
              </button>
            </div>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

export function SplitDialog({
  node,
  floor,
  pending,
  error,
  onClose,
  onSplit,
}: {
  node: ChainNode
  floor: number
  pending: boolean
  error: string | null
  onClose: () => void
  onSplit: (parts: { name: string; headcount: number }[]) => void
}) {
  const total = node.headcount ?? 0
  const [parts, setParts] = useState(() => [
    { name: `${node.title} A`, headcount: Math.ceil(total / 2) },
    { name: `${node.title} B`, headcount: Math.floor(total / 2) },
  ])
  const sum = parts.reduce((count, part) => count + (Number(part.headcount) || 0), 0)
  return (
    <div className="confirm-backdrop" role="presentation" onClick={onClose}>
      <form
        className="confirm-dialog stack"
        role="dialog"
        aria-labelledby="split-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          onSplit(parts.map((part) => ({ name: part.name, headcount: Number(part.headcount) })))
        }}
      >
        <h2 id="split-title" className="font-semibold">
          Split {node.title}
        </h2>
        <p className="text-sm">
          {total} people. Each group keeps this arm and needs at least {floor}.
        </p>
        {parts.map((part, index) => (
          <div key={index} className="grid-2">
            <label className="field">
              <span>Name</span>
              <input
                className="input"
                value={part.name}
                onChange={(event) => setParts((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, name: event.target.value } : row)))}
              />
            </label>
            <label className="field">
              <span>People</span>
              <input
                className="input"
                type="number"
                min={floor}
                value={part.headcount}
                onChange={(event) =>
                  setParts((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, headcount: Number(event.target.value) } : row)))
                }
              />
            </label>
          </div>
        ))}
        <p className="text-sm">{sum === total ? `${sum} of ${total}` : `${sum} so far, ${total} in the original`}</p>
        {error && <p className="form-error">{error}</p>}
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setParts((rows) => [...rows, { name: `${node.title} ${rows.length + 1}`, headcount: floor }])}
          >
            Add a group
          </button>
          <button type="submit" className="btn" disabled={pending}>
            Split
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

export function sameArmAndRole(study: Study, ids: string[]): boolean {
  const teams = ids
    .map((id) => study.graph.nodes.find((node) => node.id === id))
    .filter((node) => node?.kind === "people" && node.teamId)
    .map((node) => study.teams.find((team) => team.id === node?.teamId))
    .filter((team): team is Study["teams"][number] => Boolean(team))
  if (teams.length < 2 || teams.length !== ids.length) return false
  const signature = (team: (typeof teams)[number]) =>
    teamSlots(team)
      .map((slot) => slot.roleId)
      .sort()
      .join("|")
  return teams.every((team) => team.arm === teams[0].arm && signature(team) === signature(teams[0]))
}

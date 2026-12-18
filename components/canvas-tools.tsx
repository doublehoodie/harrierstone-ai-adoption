"use client"

import { LimitNote } from "@/components/limit-note"
import { teamLimit } from "@/lib/limits"
import { Handle, Position } from "@xyflow/react"
import { useEffect, useRef, useState } from "react"
import { saveInspector } from "@/app/actions"
import { Icon } from "@/components/icon"
import { titleSlots } from "@/lib/canvas-edit"
import { CANVAS_MIN_H, layerLabel } from "@/lib/chain"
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

function MemberSource({
  node,
  disabled,
  onSave,
}: {
  node: ChainNode
  disabled: boolean
  onSave: (nodeId: string, value: string) => void
}) {
  const saved = sourceValue(node.source)
  const [value, setValue] = useState(saved)
  useEffect(() => setValue(saved), [saved])
  return (
    <select
      className="input"
      aria-label={`Source for ${node.title}`}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value
        setValue(next)
        onSave(node.id, next)
      }}
    >
      <option value="">None</option>
      {sourceChoices(node.kind).map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.label}
        </option>
      ))}
    </select>
  )
}

export function GroupInspector({
  study,
  group,
  pending,
  onSplit,
  onAdd,
}: {
  study: Study
  group: CanvasGroup
  pending: boolean
  onSplit: () => void
  onAdd?: () => void
}) {
  const [note, setNote] = useState<string | null>(null)
  const members = group.childIds.flatMap((id) => {
    const node = study.graph.nodes.find((item) => item.id === id)
    return node ? [node] : []
  })
  const locked = study.design.locked
  const addLabel = groupAddLabel(study, group.id)

  async function save(nodeId: string, field: string, value: string) {
    const result = await saveInspector(study.id, nodeId, field, value)
    setNote(result.ok ? null : result.error)
  }

  return (
    <div className="inspector stack">
      <header className="stack" style={{ gap: "4px" }}>
        <p className="kicker">{layerLabel(group.kind ?? "people")}</p>
        <p className="font-semibold">{group.title}</p>
        <p className="text-sm text-muted">{members.length === 1 ? "1 block" : `${members.length} blocks`}</p>
      </header>
      {addLabel && onAdd && (
        <button type="button" className="btn" disabled={pending} onClick={onAdd}>
          {addLabel}
        </button>
      )}
      {members.length >= 2 && !locked && (
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={onSplit}>
          Split
        </button>
      )}
      {members.length === 0 && <p className="text-sm text-muted">Nothing in this group yet.</p>}
      {group.kind === "people" && !locked && <LimitNote limit={teamLimit(study, "setup")} />}
      {members.length > 0 && group.kind === "people" && (
        <table className="group-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>People</th>
              <th>Rollout</th>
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
                  <input className="input" type="number" defaultValue={node.headcount ?? 0} disabled={pending || locked || node.worker === "agent"} onBlur={(event) => void save(node.id, "headcount", event.target.value)} />
                </td>
                <td>
                  <select className="input" defaultValue={node.arm === "control" ? "control" : "treatment"} disabled={pending || locked || node.worker === "agent"} onChange={(event) => void save(node.id, "arm", event.target.value)}>
                    <option value="treatment">Gets it first</option>
                    <option value="control">Waits</option>
                  </select>
                </td>
                <td>
                  <MemberSource node={node} disabled={pending} onSave={(nodeId, value) => void save(nodeId, "source", value)} />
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
              <th>Source</th>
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
                <td>
                  <MemberSource node={node} disabled={pending} onSave={(nodeId, value) => void save(nodeId, "source", value)} />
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
                  <MemberSource node={node} disabled={pending} onSave={(nodeId, value) => void save(nodeId, "source", value)} />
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

export function groupAddLabel(study: Study, groupId: string): string | null {
  const locked = study.design.locked
  const agentMissing = study.investmentKind === "agent" && !study.graph.nodes.some((node) => node.worker === "agent")
  if (!locked && (groupId === "group-gets-it-first" || groupId === "group-waits")) return "Add team"
  if (groupId === "group-outcomes") return "Add outcome"
  if (!locked && groupId === "group-use" && agentMissing) return "Add agent"
  return null
}

export function collapsedGroupHeight(_study: Study, _groupId: string): number {
  return CANVAS_MIN_H
}

export function GroupFrame({
  data,
}: {
  data: {
    title: string
    summary: string
    collapsed: boolean
    builtin: boolean
    source: { filled: boolean; label: string } | null
    pending: boolean
    onRename: (title: string) => void
    onToggle: () => void
    onUngroup: () => void
  }
}) {
  const [title, setTitle] = useState(data.title)
  const sourceLine =
    !data.source || !data.source.label || data.source.label === "Connect" ? "Connect a source" : `Source: ${data.source.label}`
  return (
    <div className={data.collapsed ? "canvas-frame" : "canvas-frame is-open"}>
      <Handle type="target" position={Position.Left} className="studio-handle" isConnectable={false} />
      <div className="canvas-frame-head">
        <input
          className="canvas-frame-name"
          aria-label="Group name"
          title={data.title}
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
        <button
          type="button"
          className="canvas-frame-chevron"
          aria-label={data.collapsed ? "Expand" : "Collapse"}
          title={data.collapsed ? "Expand" : "Collapse"}
          onClick={data.onToggle}
        >
          <Icon name={data.collapsed ? "chevron-down" : "chevron-up"} size={16} />
        </button>
        {!data.builtin && (
          <button type="button" onClick={data.onUngroup}>
            Ungroup
          </button>
        )}
      </div>
      <p className="canvas-frame-summary">
        <span className="canvas-frame-summary-text">{data.summary}</span>
      </p>
      <p className="canvas-frame-source-line">{sourceLine}</p>
      <Handle type="source" position={Position.Right} className="studio-handle" isConnectable={false} />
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

export function AddTeamDialog({
  floor,
  pending,
  error,
  onClose,
  onSubmit,
  onFile,
}: {
  floor: number
  pending: boolean
  error: string | null
  onClose: () => void
  onSubmit: (input: { name: string; headcount: number; titles: { title: string; headcount: number }[] }) => void
  onFile: (csv: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState("")
  const [headcount, setHeadcount] = useState(String(floor))
  const [titles, setTitles] = useState("")
  const [localError, setLocalError] = useState<string | null>(null)
  const shown = localError ?? error
  return (
    <div className="confirm-backdrop" role="presentation" onClick={onClose}>
      <form
        className="confirm-dialog stack"
        role="dialog"
        aria-labelledby="add-team-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          const count = Number(headcount)
          const slots = titleSlots(titles, Number.isFinite(count) ? count : 0)
          if ("error" in slots) {
            setLocalError(slots.error)
            return
          }
          setLocalError(null)
          onSubmit({ name, headcount: count, titles: slots })
        }}
      >
        <h2 id="add-team-title" className="font-semibold">Add team</h2>
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Headcount</span>
          <input className="input" type="number" min={floor} value={headcount} onChange={(event) => setHeadcount(event.target.value)} />
        </label>
        <label className="field">
          <span>Titles</span>
          <textarea className="input" rows={4} value={titles} placeholder={"One title per line\nProduct manager, 8"} onChange={(event) => setTitles(event.target.value)} />
        </label>
        <p className="text-sm text-muted">Leave titles blank to use the team name. A comma and a number sets that title's headcount.</p>
        {shown && <p className="text-sm">{shown}</p>}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ""
            if (!file) return
            void file.text().then(onFile)
          }}
        />
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => fileRef.current?.click()}>
          From a file
        </button>
        <button type="submit" className="btn" disabled={pending}>Add team</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
      </form>
    </div>
  )
}

export function AddOutcomeDialog({
  choices,
  pending,
  error,
  onClose,
  onPick,
  onCustom,
}: {
  choices: { id: string; name: string }[]
  pending: boolean
  error: string | null
  onClose: () => void
  onPick: (metricId: string) => void
  onCustom: (input: { name: string; unit: string; direction: "higher_better" | "lower_better" }) => void
}) {
  const [name, setName] = useState("")
  const [unit, setUnit] = useState("")
  const [direction, setDirection] = useState<"higher_better" | "lower_better">("higher_better")
  return (
    <div className="confirm-backdrop" role="presentation" onClick={onClose}>
      <div className="confirm-dialog stack" role="dialog" aria-labelledby="add-outcome-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="add-outcome-title" className="font-semibold">Add outcome</h2>
        {choices.map((choice) => (
          <button key={choice.id} type="button" className="btn btn-ghost" disabled={pending} onClick={() => onPick(choice.id)}>
            {choice.name}
          </button>
        ))}
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            onCustom({ name, unit, direction })
          }}
        >
          <p className="text-sm">Or define your own.</p>
          <label className="field">
            <span>Name</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span>Unit</span>
            <input className="input" value={unit} onChange={(event) => setUnit(event.target.value)} />
          </label>
          <label className="field">
            <span>Direction</span>
            <select className="input" value={direction} onChange={(event) => setDirection(event.target.value as "higher_better" | "lower_better")}>
              <option value="higher_better">Higher is better</option>
              <option value="lower_better">Lower is better</option>
            </select>
          </label>
          {error && <p className="text-sm">{error}</p>}
          <button type="submit" className="btn" disabled={pending}>Add outcome</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </form>
      </div>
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

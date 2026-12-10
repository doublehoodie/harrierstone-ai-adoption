"use client"

import { useState } from "react"
import { teamSlots } from "@/lib/org"
import type { ChainNode, Study } from "@/lib/types"

export function CanvasToolbar({
  onGroup,
  onDuplicate,
  onDelete,
  onAlign,
  onMerge,
  showMerge,
}: {
  onGroup: () => void
  onDuplicate: () => void
  onDelete: () => void
  onAlign: (mode: "left" | "top" | "distribute") => void
  onMerge: () => void
  showMerge: boolean
}) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Selection">
      <button type="button" onClick={onGroup}>Group</button>
      <button type="button" onClick={onDuplicate}>Duplicate</button>
      <button type="button" onClick={onDelete}>Delete</button>
      <button type="button" onClick={() => onAlign("left")}>Align left</button>
      <button type="button" onClick={() => onAlign("top")}>Align top</button>
      <button type="button" onClick={() => onAlign("distribute")}>Distribute</button>
      {showMerge && <button type="button" onClick={onMerge}>Merge</button>}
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
    count: number
    collapsed: boolean
    onRename: (title: string) => void
    onToggle: () => void
    onUngroup: () => void
  }
}) {
  const [title, setTitle] = useState(data.title)
  return (
    <div className="canvas-frame">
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
      <button type="button" onClick={data.onToggle}>
        {data.collapsed ? `${data.count} nodes` : "Collapse"}
      </button>
      <button type="button" onClick={data.onUngroup}>
        Ungroup
      </button>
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

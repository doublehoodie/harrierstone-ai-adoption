"use client"

import {
  Background,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type OnNodeDrag,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  addCanvasAgent,
  addCanvasOutcome,
  addCanvasTeam,
  alignCanvas,
  connectChain,
  deleteCanvasNodes,
  disconnectChain,
  duplicateCanvasNodes,
  groupCanvasNodes,
  mergeCanvasPeople,
  moveCanvasNodes,
  placeCanvasNode,
  removeCanvasNode,
  renameCanvasGroup,
  restoreCanvas,
  splitCanvasGroup,
  tidyCanvas,
  toggleCanvasGroup,
  ungroupCanvas,
  uploadOrg,
} from "@/app/actions"
import { AddOutcomeDialog, AddTeamDialog, CanvasToolbar, collapsedGroupHeight, GroupFrame, GroupInspector, groupAddLabel, sameArmAndRole } from "@/components/canvas-tools"
import { takeSnapshot, viewGroups, type CanvasSnapshot } from "@/lib/canvas-edit"
import { NodeInspector } from "@/components/node-inspector"
import { Icon } from "@/components/icon"
import { StudioRead } from "@/components/studio-read"
import { StudyWorkspace } from "@/components/study-workspace"
import { Status, useRunner } from "@/components/use-runner"
import { LINE_HINT, lineEvidence } from "@/lib/line-evidence"
import { canvasSource, groupSourceFace } from "@/lib/node-source"
import {
  CONDITION_ITEMS,
  KIND_TONE,
  canvasEdges,
  canvasNodes,
  faceOf,
  groupEdges,
  groupSummary,
  isBuiltinGroup,
  layerLabel,
  CANVAS_MIN_H,
  CANVAS_W,
  type CanvasFace,
} from "@/lib/chain"
import type { Report } from "@/lib/analysis"
import type { CheckInPanel } from "@/lib/checkin"
import type { StoredReading } from "@/lib/readings"
import type { Occupation } from "@/lib/ontology"
import { baselineReady, weekCounts } from "@/lib/progress"
import { canonicalMode, defaultMode, type CanvasMode } from "@/lib/status"
import { getTemplate } from "@/lib/templates"
import type { ChainNode, Study, Template } from "@/lib/types"
import type { BenchmarkPeer, Connection as SourceConnection } from "@/lib/workspace"

type LayerNodeData = {
  label: string
  kind: ChainNode["kind"]
  subtitle: string
  meta?: string
  sourceDot?: boolean
  sourceLabel?: string
  secondary: boolean
  status?: string | null
  mark: string
}

function liveStatusFor(node: ChainNode, study: Study, report: Report): string | null {
  const weeks = weekCounts(study)
  if (node.kind === "investment") return baselineReady(study) ? `Baseline ${weeks.pre} weeks` : "Baseline short"
  if (node.kind === "use") {
    const share = node.threshold?.share ?? study.useThreshold.share
    return `Use target ${Math.round(share * 100)}%`
  }
  if (node.kind === "outcome") {
    const effect = report.effects.find((item) => item.metricId === node.metricId)
    if (!effect || effect.did == null) return `${weeks.post} weeks in`
    return "Trend recorded"
  }
  if (node.kind === "experience") {
    const latest = study.pulses[study.pulses.length - 1]
    if (!latest || latest.invited === 0) return "No check-in replies yet"
    const rate = latest.responses / latest.invited
    const pct = Math.round(rate * 100)
    return rate >= 0.4 ? `Check-in replies: ${pct}%` : `Check-in replies: ${pct}% (below 40%)`
  }
  if (node.kind === "verdict") return report.chain.reason ? report.chain.label : report.title
  if (node.kind === "value") {
    const conversion = node.conversion
    if (conversion?.kind === "rate") return `$${conversion.amount} per ${conversion.unit}`
    if (conversion?.kind === "dollars") return "Already in dollars"
    return "Not converted to money yet."
  }
  return null
}

function kindTone(kind: ChainNode["kind"]) {
  return KIND_TONE[kind]
}

function sourceLineFor(study: Study, node: ChainNode, connections: Record<string, SourceConnection>): string | null {
  const source = canvasSource(study, node)
  if (!source) return null
  if (!source.label || source.label === "Connect") return "Connect a source"
  const health = node.source?.connectionId ? connections[node.source.adapterId]?.health : undefined
  if (health?.lastError) return `Source: ${source.label}. Sync failed`
  return `Source: ${source.label}`
}

function toFlowNode(
  node: ChainNode,
  selected: boolean,
  mode: CanvasMode,
  study: Study,
  report: Report,
  connections: Record<string, SourceConnection>,
): Node<LayerNodeData> {
  const status = liveStatusFor(node, study, report)
  const meta =
    node.kind === "condition"
      ? conditionFace(node, study)
      : node.kind === "outcome" && study.metrics.find((metric) => metric.id === node.metricId)?.addedAfterGoLive
        ? "Added after go-live"
        : node.kind === "people" && node.headcount
          ? `${node.headcount} people`
          : undefined
  return {
    id: node.id,
    type: "layer",
    position: { x: node.x ?? 0, y: node.y ?? 0 },
    selected,
    data: {
      label: layerLabel(node.kind),
      kind: node.kind,
      subtitle: node.title,
      meta,
      sourceLabel: sourceLineFor(study, node, connections) ?? undefined,
      secondary: false,
      status,
      mark: kindTone(node.kind).mark,
    },
    connectable: true,
    initialWidth: CANVAS_W,
    initialHeight: CANVAS_MIN_H,
    style: {
      border: selected ? "1px solid #0a0a0a" : "1px solid #e4e4e4",
      borderLeft: `3px solid ${kindTone(node.kind).mark}`,
      borderRadius: 8,
      background: "#ffffff",
      width: CANVAS_W,
      minHeight: CANVAS_MIN_H,
      opacity: 1,
      fontSize: 14,
      padding: "12px 12px 12px 16px",
      boxShadow: "none",
    },
  }
}

function conditionFace(node: ChainNode, study: Study): string {
  const item = CONDITION_ITEMS.find((entry) => entry.id === node.conditionId)
  if (item?.kind === "rated") {
    const visible = (node.ratings ?? []).filter((rating) => rating.n >= study.privacyFloor)
    if (visible.length === 0) return "?"
    const mean = visible.reduce((sum, rating) => sum + rating.mean, 0) / visible.length
    return mean.toFixed(1)
  }
  const marks = (node.marks ?? []).filter((mark) => mark.met === true || mark.met === false)
  if (marks.length === 0) return "?"
  if (marks.every((mark) => mark.met === true)) return "Yes"
  if (marks.every((mark) => mark.met === false)) return "No"
  return "?"
}

function LayerNode({ data }: { data: LayerNodeData }) {
  const status = [data.status, data.meta].filter(Boolean).join(". ")
  return (
    <div className="studio-node-body" role="button" tabIndex={0} aria-label={`${data.label}: ${data.subtitle}`}>
      <Handle type="target" position={Position.Left} className="studio-handle" />
      <strong className="studio-node-title" title={data.subtitle}>
        {data.subtitle}
      </strong>
      {status && <span className="studio-node-status">{status}</span>}
      {data.sourceLabel && <span className="studio-node-source">{data.sourceLabel}</span>}
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

const nodeTypes = { layer: LayerNode, frame: GroupFrame }
const MemoNodeInspector = memo(NodeInspector)

function toFlowEdge(edge: ReturnType<typeof canvasEdges>[number], study: Study, report: Report): Edge {
  const evidence = lineEvidence(study, report, edge.underlying)
  return {
    id: edge.id,
    source: edge.from,
    target: edge.to,
    animated: evidence === "missing",
    data: { hint: evidence ? LINE_HINT[evidence] : undefined },
    style: {
      stroke: evidence === "broken" ? "#9d4328" : "#8a8a8a",
      strokeWidth: 1.75,
      strokeDasharray: evidence === "assumed" ? "6 4" : undefined,
    },
  }
}

function CanvasBoard({
  study,
  report,
  occupations,
  templates,
  connections,
  checkin = null,
  history = [],
  balance,
  postAlreadyIn,
  peers = [],
  privacyFloor = 5,
  readOnly = false,
}: {
  study: Study
  report: Report
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  checkin?: CheckInPanel | null
  history?: StoredReading[]
  balance: string | null
  postAlreadyIn: boolean
  peers?: BenchmarkPeer[]
  privacyFloor?: number
  readOnly?: boolean
}) {
  // A read-only sample cannot save which groups are open, so that choice stays in this browser.
  const viewKey = `canvas-open:${study.id}`
  const [openView, setOpenView] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!readOnly) return
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(viewKey) ?? "{}")
      if (saved && typeof saved === "object") setOpenView(saved as Record<string, boolean>)
    } catch {
      /* Ignore a bad saved value. */
    }
  }, [readOnly, viewKey])
  const graph = useMemo(() => (readOnly ? viewGroups(study.graph, openView) : study.graph), [readOnly, study.graph, openView])
  const locked = Boolean(study.design.locked)
  const search = useSearchParams()
  const faceParam = search.get("face") as CanvasFace | null
  const modeParam = search.get("mode")
  const mode: CanvasMode = canonicalMode(modeParam) ?? defaultMode(study)
  const { run, pending, error, warnings } = useRunner()
  const { fitView, zoomIn, zoomOut, setViewport, getNodes } = useReactFlow()
  const fit = { padding: 0.04, maxZoom: 1 }
  const flowRef = useRef<HTMLDivElement>(null)
  const fitChain = useCallback(
    (duration = 200) => {
      const host = flowRef.current
      const nodesNow = getNodes()
      if (!host || nodesNow.length === 0) {
        void fitView({ ...fit, duration })
        return
      }
      const width = Math.max(1, host.clientWidth)
      const height = Math.max(1, host.clientHeight)
      const pad = 0.04
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const node of nodesNow) {
        const w = typeof node.width === "number" ? node.width : CANVAS_W
        const h = typeof node.height === "number" ? node.height : CANVAS_MIN_H
        minX = Math.min(minX, node.position.x)
        minY = Math.min(minY, node.position.y)
        maxX = Math.max(maxX, node.position.x + w)
        maxY = Math.max(maxY, node.position.y + h)
      }
      const boundsW = Math.max(1, maxX - minX)
      const boundsH = Math.max(1, maxY - minY)
      const zoom = Math.min(1, ((1 - pad * 2) * width) / boundsW, ((1 - pad * 2) * height) / boundsH)
      if (zoom >= 0.75) {
        void fitView({ ...fit, duration })
        return
      }
      const x = pad * width - minX * 0.75
      const y = pad * height - minY * 0.75
      void setViewport({ x, y, zoom: 0.75 }, { duration })
    },
    [fitView, getNodes, setViewport],
  )
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (faceParam) {
      const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
      if (match) return match.id
    }
    return graph.nodes.find((node) => node.kind === "investment")?.id ?? null
  })
  const [outline, setOutline] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const pickedRef = useRef<string[]>([])
  const noteId = useRef(0)
  const dropRef = useRef({ x: 24, y: 24 })
  const [linkNote, setLinkNote] = useState<{ id: number; text: string; x: number; y: number } | null>(null)
  const [teamArm, setTeamArm] = useState<"treatment" | "control" | null>(null)
  const [outcomeOpen, setOutcomeOpen] = useState(false)
  const past = useRef<CanvasSnapshot[]>([])
  const future = useRef<CanvasSnapshot[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const draggingRef = useRef(false)
  const nodesRef = useRef<Node[]>([])
  const selectedIdRef = useRef(selectedId)
  const pendingRef = useRef(pending)
  selectedIdRef.current = selectedId
  pendingRef.current = pending
  const editing = mode === "build" && !locked

  async function commit(work: () => Promise<import("@/lib/result").ActionResult>) {
    const before = takeSnapshot(study)
    const result = await run(work)
    if (result?.ok) {
      past.current = [...past.current, before].slice(-40)
      future.current = []
      setCanUndo(true)
    }
    return result
  }

  async function undo() {
    const before = past.current.pop()
    if (!before) return
    setCanUndo(past.current.length > 0)
    future.current.push(takeSnapshot(study))
    await run(() => restoreCanvas(study.id, before))
  }

  async function redo() {
    const next = future.current.pop()
    if (!next || !editing) return
    past.current.push(takeSnapshot(study))
    await run(() => restoreCanvas(study.id, next))
  }

  function selectNode(nodeId: string | undefined, face: string) {
    const match = (nodeId && graph.nodes.find((node) => node.id === nodeId)) || graph.nodes.find((node) => faceOf(node.kind) === face)
    if (match) {
      setSelectedId(match.id)
    }
  }

  useEffect(() => {
    if (!faceParam) return
    const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
    if (match) setSelectedId(match.id)
  }, [faceParam, graph.nodes])

  const initialNodes = useMemo(
    () => canvasNodes(graph).map((node) => toFlowNode(node, node.id === selectedId, mode, study, report, connections)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once
    [],
  )
  const initialEdges = useMemo(() => canvasEdges(graph).map((edge) => toFlowEdge(edge, study, report)), [])
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)
  nodesRef.current = nodes

  useEffect(() => {
    // Rebuild from the study when the chain changes. Selection and the in-flight save
    // must not do this: they run while a block is moving and would snap it backward.
    const flow = canvasNodes(graph).map((node) => toFlowNode(node, pickedRef.current.includes(node.id), mode, study, report, connections))
    const groups = graph.groups ?? []
    const live = draggingRef.current ? new Map(nodesRef.current.map((node) => [node.id, node.position])) : null
    const hidden = new Set(groups.filter((group) => group.collapsed).flatMap((group) => group.childIds))
    const visible = flow.filter((node) => !hidden.has(node.id))
    for (const node of visible) {
      const group = groups.find((item) => !item.collapsed && item.childIds.includes(node.id))
      if (!group) continue
      const chain = graph.nodes.find((item) => item.id === node.id)
      node.parentId = group.id
      node.position = live?.get(node.id) ?? { x: (chain?.x ?? 0) - group.x, y: (chain?.y ?? 0) - group.y }
      node.zIndex = 1
    }
    if (live) {
      for (const node of visible) {
        const position = live.get(node.id)
        if (position && !node.parentId) node.position = position
      }
    }
    const frames = groups.map((group) => {
      const tone = KIND_TONE[group.kind ?? "people"]
      const collapsed = group.collapsed
      return {
        id: group.id,
        type: "frame" as const,
        position: live?.get(group.id) ?? { x: group.x, y: group.y },
        selected: selectedIdRef.current === group.id,
        selectable: true,
        connectable: false,
        zIndex: 0,
        style: {
          width: collapsed ? CANVAS_W : group.width || 264,
          height: collapsed ? collapsedGroupHeight(study, group.id) : group.height,
          background: "#fff",
          border: "1px solid #e4e4e4",
          borderRadius: 8,
          padding: 0,
          boxShadow: `inset 3px 0 0 ${tone.mark}`,
        },
        data: {
          title: group.title,
          summary: groupSummary(study, group),
          collapsed,
          builtin: isBuiltinGroup(group),
          source: groupSourceFace(study, group),
          pending: pendingRef.current,
          onRename: (title: string) => {
            void commit(() => renameCanvasGroup(study.id, group.id, title))
          },
          onToggle: () => {
            if (readOnly) {
              setOpenView((current) => {
                const next = { ...current, [group.id]: group.collapsed }
                try {
                  window.localStorage.setItem(viewKey, JSON.stringify(next))
                } catch {
                  /* Storage can be full or blocked. The group still opens. */
                }
                return next
              })
              return
            }
            void commit(() => toggleCanvasGroup(study.id, group.id, !group.collapsed))
          },
          onUngroup: () => {
            void commit(() => ungroupCanvas(study.id, group.id))
          },
        },
      }
    })
    setNodes([...frames, ...visible] as Node[])
    setEdges(groupEdges(graph).map((edge) => toFlowEdge(edge, study, report)))
  }, [graph, mode, study, report, setNodes, setEdges])

  useEffect(() => {
    setNodes((current) => {
      let changed = false
      const next = current.map((node) => {
        if (node.type !== "frame") return node
        const data = node.data as { pending?: boolean }
        const selected = node.id === selectedId
        if (data.pending === pending && node.selected === selected) return node
        changed = true
        return { ...node, selected, data: { ...node.data, pending } }
      })
      return changed ? next : current
    })
  }, [pending, selectedId, setNodes])

  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null

  function showNote(text: string) {
    const id = noteId.current + 1
    noteId.current = id
    const point = dropRef.current
    setLinkNote({ id, text, x: point.x, y: point.y })
    window.setTimeout(() => {
      setLinkNote((current) => (current?.id === id ? null : current))
    }, 4400)
  }

  const onConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || locked) return
      void (async () => {
        const before = takeSnapshot(study)
        const result = await connectChain(study.id, conn.source!, conn.target!)
        if (!result.ok) {
          showNote(result.error)
          return
        }
        past.current = [...past.current, before].slice(-40)
        future.current = []
      })()
    },
    [locked, study],
  )

  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent) => {
    const host = flowRef.current
    const point = "clientX" in event ? event : event.changedTouches[0]
    if (!host || !point) return
    const box = host.getBoundingClientRect()
    dropRef.current = { x: point.clientX - box.left, y: point.clientY - box.top }
  }, [])

  const onNodeDragStart: OnNodeDrag = useCallback(() => {
    draggingRef.current = true
  }, [])

  const snap = (n: number) => Math.round(n / 8) * 8

  const onNodeDragStop: OnNodeDrag = useCallback(
    (event, node, dragged) => {
      draggingRef.current = false
      const moving = dragged && dragged.length > 0 ? dragged : [node]
      const groups = graph.groups ?? []
      const frameIds = new Set(moving.filter((item) => item.type === "frame").map((item) => item.id))
      const positions: { id: string; x: number; y: number }[] = []
      const groupMoves: { id: string; x: number; y: number }[] = []
      const seen = new Set<string>()

      for (const frame of moving.filter((item) => item.type === "frame")) {
        const group = groups.find((item) => item.id === frame.id)
        if (!group) continue
        const nextX = snap(frame.position.x)
        const nextY = snap(frame.position.y)
        const dx = nextX - group.x
        const dy = nextY - group.y
        groupMoves.push({ id: group.id, x: nextX, y: nextY })
        for (const id of group.childIds) {
          if (seen.has(id)) continue
          const child = graph.nodes.find((item) => item.id === id)
          if (!child) continue
          seen.add(id)
          positions.push({ id, x: snap((child.x ?? 0) + dx), y: snap((child.y ?? 0) + dy) })
        }
      }

      const layers = moving.filter((item) => item.type !== "frame" && !(item.parentId && frameIds.has(item.parentId)))
      const singleFree = layers.length === 1 && frameIds.size === 0 && !locked
      if (!singleFree) {
        for (const layer of layers) {
          if (seen.has(layer.id)) continue
          const parent = groups.find((group) => group.id === layer.parentId)
          seen.add(layer.id)
          positions.push({
            id: layer.id,
            x: snap(parent ? parent.x + layer.position.x : layer.position.x),
            y: snap(parent ? parent.y + layer.position.y : layer.position.y),
          })
        }
        if (positions.length === 0 && groupMoves.length === 0) return
        const before = takeSnapshot(study)
        void (async () => {
          const result = await moveCanvasNodes(study.id, positions, groupMoves)
          if (!result.ok) return
          past.current = [...past.current, before].slice(-40)
          future.current = []
          setCanUndo(true)
        })()
        return
      }

      const only = layers[0]
      const parent = groups.find((group) => group.id === only.parentId)
      const x = snap(parent ? parent.x + only.position.x : only.position.x)
      const y = snap(parent ? parent.y + only.position.y : only.position.y)
      const probeX = x + CANVAS_W / 2
      const probeY = y + CANVAS_MIN_H / 2
      const chain = graph.nodes.find((item) => item.id === only.id)
      const bounds = (group: { id: string; collapsed: boolean; width: number; height: number }) => ({
        width: group.collapsed ? CANVAS_W : group.width,
        height: group.collapsed ? collapsedGroupHeight(study, group.id) : group.height,
      })
      const hit = groups.find((group) => {
        if (group.id === parent?.id) return false
        const size = bounds(group)
        return probeX >= group.x && probeX <= group.x + size.width && probeY >= group.y && probeY <= group.y + size.height
      })
      let nextGroup = parent?.id ?? null
      if (hit && chain && hit.kind && hit.kind !== chain.kind) {
        const host = flowRef.current
        const point = "clientX" in event ? event : null
        if (host && point) {
          const box = host.getBoundingClientRect()
          dropRef.current = { x: point.clientX - box.left, y: point.clientY - box.top }
        }
        showNote("Groups hold one kind of block.")
      } else if (hit) {
        nextGroup = hit.id
      } else if (parent) {
        const size = bounds(parent)
        const inside = probeX >= parent.x && probeX <= parent.x + size.width && probeY >= parent.y && probeY <= parent.y + size.height
        if (!inside) nextGroup = null
      }
      const before = takeSnapshot(study)
      void (async () => {
        const result = await placeCanvasNode(study.id, only.id, x, y, nextGroup)
        if (!result.ok) {
          showNote(result.error)
          return
        }
        past.current = [...past.current, before].slice(-40)
        future.current = []
        setCanUndo(true)
      })()
    },
    [graph, locked, study],
  )

  const [detailTick, setDetailTick] = useState(0)
  const onNodeClick: NodeMouseHandler = useCallback((_event, node) => {
    setSelectedId(node.id)
    setDetailTick((tick) => tick + 1)
  }, [])

  const [lineTip, setLineTip] = useState<{ text: string; x: number; y: number; left: boolean; up: boolean } | null>(null)
  const showLineTip = useCallback((event: React.MouseEvent, edge: Edge) => {
    const host = flowRef.current
    const text = (edge.data as { hint?: string } | undefined)?.hint
    if (!host || !text) return
    const box = host.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    // Flip toward the middle near the right or bottom edge, so the message stays on screen.
    setLineTip({ text, x, y, left: x > box.width - 240, up: y > box.height - 60 })
  }, [])
  const hideLineTip = useCallback(() => setLineTip(null), [])

  const onPaneClick = useCallback(() => {
    setSelectedId(null)
  }, [])

  const onEdgeDoubleClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      if (locked) return
      if (edge.id.startsWith("bundle-")) {
        const host = flowRef.current
        if (host) {
          const box = host.getBoundingClientRect()
          dropRef.current = { x: event.clientX - box.left, y: event.clientY - box.top }
        }
        showNote("Open the group to change a link.")
        return
      }
      void commit(() => disconnectChain(study.id, edge.id))
    },
    [locked, study.id],
  )

  // Keep this memoized with an empty dependency list. A new function on each
  // render makes React Flow fire onSelectionChange again, and setPicked then loops.
  const onSelectionChange = useCallback(({ nodes }: { nodes: { id: string }[] }) => {
    const ids = nodes.map((n) => n.id).filter((id) => id !== "conditions-group" && !id.startsWith("group-"))
    if (ids.join("|") === pickedRef.current.join("|")) return
    pickedRef.current = ids
    setPicked(ids)
  }, [])

  function removeSelected() {
    const addedLater = selected?.kind === "outcome" && study.metrics.some((metric) => metric.id === selected.metricId && metric.addedAfterGoLive)
    if (!selectedId || (locked && !addedLater)) return
    void commit(async () => {
      const result = await removeCanvasNode(study.id, selectedId)
      if (result.ok) setSelectedId(null)
      return result
    })
  }

  function tidy() {
    void run(() => tidyCanvas(study.id))
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)) return
      if (!editing) return
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === "a") {
        event.preventDefault()
        setNodes((current) => current.map((node) => ({ ...node, selected: node.type === "layer" && node.id !== "conditions-group" })))
        return
      }
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault()
        if (event.shiftKey) void redo()
        else void undo()
        return
      }
      if ((event.key === "Delete" || event.key === "Backspace") && picked.length > 0) {
        event.preventDefault()
        void commit(() => deleteCanvasNodes(study.id, picked))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [editing, picked, study.id, setNodes])

  const selectedGroup = (graph.groups ?? []).find((group) => group.id === selectedId) ?? null
  const mixedKinds = new Set(picked.map((id) => graph.nodes.find((node) => node.id === id)?.kind).filter(Boolean)).size > 1

  function openGroupAdd(groupId: string) {
    if (groupId === "group-gets-it-first") setTeamArm("treatment")
    else if (groupId === "group-waits") setTeamArm("control")
    else if (groupId === "group-outcomes") setOutcomeOpen(true)
    else if (groupId === "group-use") void commit(() => addCanvasAgent(study.id))
  }

  const detail = selectedGroup ? (
    <GroupInspector
      study={study}
      group={selectedGroup}
      pending={pending}
      onSplit={() => void commit(() => splitCanvasGroup(study.id, selectedGroup.id))}
      onAdd={groupAddLabel(study, selectedGroup.id) ? () => openGroupAdd(selectedGroup.id) : undefined}
    />
  ) : selected ? (
    <MemoNodeInspector study={study} node={selected} report={report} mode={mode} occupations={occupations} connections={connections} checkin={checkin} />
  ) : (
    <p className="text-sm text-muted">Nothing selected</p>
  )

  if (mode === "report") {
    return (
      <StudyWorkspace study={study} report={report} detailOpen={false}>
        <StudioRead study={study} report={report} history={history} peers={peers} privacyFloor={privacyFloor} />
      </StudyWorkspace>
    )
  }

  return (
    <StudyWorkspace
      study={study}
      report={report}
      onSelectNode={selectNode}
      detail={detail}
      detailOpen={Boolean(selected || selectedGroup)}
      detailTick={detailTick}
    >
      <div className="studio-canvas-tools no-print">
        <div className="row">
          <button type="button" className="icon-btn" aria-label="Undo" title="Undo" disabled={pending || !canUndo} onClick={() => void undo()}>
            <Icon name="undo" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in" onClick={() => zoomIn({ duration: 200 })}>
            <Icon name="plus" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => zoomOut({ duration: 200 })}>
            <Icon name="minus" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Fit to screen" title="Fit to screen" onClick={() => fitChain(200)}>
            <Icon name="fit" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Tidy up" title="Tidy up" disabled={pending} onClick={tidy}>
            <Icon name="tidy" size={16} />
          </button>
          <button type="button" className={outline ? "icon-btn on" : "icon-btn"} aria-label="Outline" title="Outline" aria-pressed={outline} onClick={() => setOutline((value) => !value)}>
            <Icon name="outline" size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Remove"
            title="Remove"
            disabled={pending || (locked && !(selected?.kind === "outcome" && study.metrics.some((metric) => metric.id === selected.metricId && metric.addedAfterGoLive))) || !selected || selected.kind === "investment" || selected.kind === "verdict"}
            onClick={removeSelected}
          >
            <Icon name="remove" size={16} />
          </button>
        </div>
      </div>

      <div className="studio-flow" ref={flowRef} data-mode={mode}>
        {editing && picked.length >= 2 && (
          <CanvasToolbar
            groupDisabled={mixedKinds}
            showMerge={sameArmAndRole(study, picked)}
            onGroup={() => {
              if (mixedKinds) {
                showNote("Groups hold one kind of block.")
                return
              }
              void commit(() => groupCanvasNodes(study.id, picked))
            }}
            onDuplicate={() => void commit(() => duplicateCanvasNodes(study.id, picked))}
            onDelete={() => void commit(() => deleteCanvasNodes(study.id, picked))}
            onAlign={(alignMode) => void commit(() => alignCanvas(study.id, picked, alignMode))}
            onMerge={() => void commit(() => mergeCanvasPeople(study.id, picked))}
          />
        )}
        {linkNote && (
          <p className="link-note" style={{ left: linkNote.x, top: linkNote.y }}>
            {linkNote.text}
          </p>
        )}
        {lineTip && !linkNote && (
          <p
            className="link-note line-tip"
            role="tooltip"
            style={{
              left: lineTip.left ? lineTip.x - 12 : lineTip.x + 12,
              top: lineTip.up ? lineTip.y - 12 : lineTip.y + 12,
              transform: `translate(${lineTip.left ? "-100%" : "0"}, ${lineTip.up ? "-100%" : "0"})`,
            }}
          >
            {lineTip.text}
          </p>
        )}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onNodeClick={onNodeClick}
          onNodeDragStart={onNodeDragStart}
          onNodeDragStop={onNodeDragStop}
          onEdgeMouseEnter={showLineTip}
          onEdgeMouseMove={showLineTip}
          onEdgeMouseLeave={hideLineTip}
          onEdgeDoubleClick={onEdgeDoubleClick}
          onPaneClick={onPaneClick}
          onSelectionChange={onSelectionChange}
          selectionOnDrag={editing}
          panOnDrag={mode === "build" ? [1, 2] : true}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode="Shift"
          selectionKeyCode={null}
          deleteKeyCode={null}
          fitView={false}
          onInit={() => fitChain(0)}
          panOnScroll
          minZoom={0.4}
          maxZoom={1.4}
          nodesDraggable={!readOnly}
          nodesConnectable={!locked}
          edgesReconnectable={!locked}
          snapToGrid
          snapGrid={[8, 8]}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={8} size={1} color="#e4e4e4" />
        </ReactFlow>
      </div>

      {outline && (
        <nav className="studio-outline" aria-label="Chain outline">
          <h2 className="font-semibold">Outline</h2>
          <ul>
            {canvasNodes(graph).map((node) => (
              <li key={node.id}>
                <button type="button" className={node.id === selectedId ? "on" : undefined} onClick={() => setSelectedId(node.id)}>
                  {layerLabel(node.kind)}: {node.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {teamArm && (
        <AddTeamDialog
          floor={study.privacyFloor}
          pending={pending}
          error={error}
          onClose={() => setTeamArm(null)}
          onSubmit={(input) => {
            const arm = teamArm
            void commit(async () => {
              const result = await addCanvasTeam(study.id, arm, input.name, input.headcount, input.titles)
              if (result.ok) setTeamArm(null)
              return result
            })
          }}
          onFile={(csv) => {
            setTeamArm(null)
            void run(() => uploadOrg(study.id, csv))
          }}
        />
      )}
      {outcomeOpen && (
        <AddOutcomeDialog
          choices={getTemplate(study.functionId).metrics
            .filter((metric) => !study.metrics.some((item) => item.id === metric.id))
            .map((metric) => ({ id: metric.id, name: metric.name }))}
          pending={pending}
          error={error}
          onClose={() => setOutcomeOpen(false)}
          onPick={(metricId) => {
            void commit(async () => {
              const result = await addCanvasOutcome(study.id, { metricId })
              if (result.ok) setOutcomeOpen(false)
              return result
            })
          }}
          onCustom={(input) => {
            void commit(async () => {
              const result = await addCanvasOutcome(study.id, input)
              if (result.ok) setOutcomeOpen(false)
              return result
            })
          }}
        />
      )}
      <Status error={error} warnings={warnings} />
    </StudyWorkspace>
  )
}

export function StudyCanvas(props: {
  study: Study
  report: Report
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  checkin?: CheckInPanel | null
  history?: StoredReading[]
  balance: string | null
  postAlreadyIn: boolean
  peers?: BenchmarkPeer[]
  privacyFloor?: number
  readOnly?: boolean
}) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  )
}

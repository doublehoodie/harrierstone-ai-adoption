"use client"

import {
  Background,
  Controls,
  Handle,
  MiniMap,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  addCanvasNode,
  alignCanvas,
  connectChain,
  deleteCanvasNodes,
  disconnectChain,
  duplicateCanvasNodes,
  groupCanvasNodes,
  mergeCanvasPeople,
  moveCanvasNodes,
  moveChainNode,
  removeCanvasNode,
  renameCanvasGroup,
  restoreCanvas,
  splitCanvasPeople,
  toggleCanvasGroup,
  ungroupCanvas,
  uploadOrg,
  useSampleOrg,
} from "@/app/actions"
import { CanvasToolbar, GroupFrame, SplitBar, SplitDialog, sameArmAndRole } from "@/components/canvas-tools"
import { takeSnapshot, type CanvasSnapshot } from "@/lib/canvas-edit"
import { LinkInspector, NodeInspector } from "@/components/node-inspector"
import { Icon } from "@/components/icon"
import { StudioRead } from "@/components/studio-read"
import { StudyWorkspace } from "@/components/study-workspace"
import { Status, UploadButton, useRunner } from "@/components/use-runner"
import { sourceFaceLabel } from "@/lib/node-source"
import {
  CANVAS_PALETTE,
  CONDITION_ITEMS,
  KIND_TONE,
  canvasEdges,
  canvasNodes,
  faceOf,
  layerLabel,
  tidyLayout,
  type CanvasFace,
  type CanvasKind,
} from "@/lib/chain"
import type { Report } from "@/lib/analysis"
import type { Occupation } from "@/lib/ontology"
import { baselineReady, weekCounts } from "@/lib/progress"
import { canonicalMode, defaultMode, type CanvasMode } from "@/lib/status"
import type { ChainNode, Study, Template } from "@/lib/types"
import type { BenchmarkPeer, Connection as SourceConnection } from "@/lib/workspace"

type LayerNodeData = {
  label: string
  kind: ChainNode["kind"]
  subtitle: string
  meta?: string
  source?: string
  secondary: boolean
  lane?: string
  status?: string | null
  mark: string
  expander?: boolean
  expanded?: boolean
}

function liveStatusFor(node: ChainNode, study: Study, report: Report): string | null {
  const weeks = weekCounts(study)
  if (node.kind === "investment") return baselineReady(study) ? `Baseline ${weeks.pre} weeks` : "Baseline short"
  if (node.kind === "use") {
    const share = node.threshold?.share ?? study.useThreshold.share
    return `Bar ${Math.round(share * 100)}%`
  }
  if (node.kind === "outcome") {
    const effect = report.effects.find((item) => item.metricId === node.metricId)
    if (!effect || effect.did == null) return `${weeks.post} weeks in`
    return "Trend on file"
  }
  if (node.kind === "experience") {
    const rate = study.pulses[0] ? study.pulses[0].responses / Math.max(1, study.pulses[0].invited) : 0
    return rate >= 0.4 ? `Check-in ${Math.round(rate * 100)}%` : `Check-in below 40%`
  }
  if (node.kind === "verdict") return report.chain.reason ? report.chain.label : report.title
  if (node.kind === "value") return node.conversion?.kind === "none" ? "Cost per outcome" : "Value set"
  return null
}

function kindTone(kind: ChainNode["kind"]) {
  return KIND_TONE[kind]
}

function toFlowNode(node: ChainNode, selected: boolean, mode: CanvasMode, study: Study, report: Report): Node<LayerNodeData> {
  const secondary = node.kind === "condition" || node.kind === "experience"
  const lane = node.kind === "people" ? (node.arm === "control" ? "Waits" : node.arm === "treatment" || node.worker === "agent" ? "Gets it first" : "Unassigned") : undefined
  return {
    id: node.id,
    type: "layer",
    position: { x: node.x ?? 0, y: node.y ?? 0 },
    selected,
    data: {
      label: layerLabel(node.kind),
      kind: node.kind,
      subtitle: node.title,
      meta:
        node.kind === "condition"
          ? conditionFace(node, study)
          : node.kind === "outcome" && study.metrics.find((metric) => metric.id === node.metricId)?.addedAfterGoLive
            ? "Added after go-live"
            : node.kind === "people" && node.headcount
              ? `${node.headcount} people`
              : undefined,
      source: sourceFaceLabel(study, node) || undefined,
      secondary,
      lane,
      status: mode === "run" ? liveStatusFor(node, study, report) : null,
      mark: kindTone(node.kind).mark,
    },
    draggable: true,
    connectable: true,
    initialWidth: secondary ? 188 : 268,
    initialHeight: secondary ? 72 : 92,
    style: {
      border: selected ? "2px solid #0a0a0a" : secondary ? "1px dashed #c9c9c9" : "1px solid #c9c9c9",
      borderRadius: 14,
      background: kindTone(node.kind).fill,
      width: secondary ? 188 : 268,
      minHeight: secondary ? 72 : 92,
      opacity: secondary ? 0.9 : 1,
      fontSize: 14,
      padding: secondary ? "12px 14px" : "14px 16px",
      boxShadow: selected ? "0 10px 28px rgba(28, 25, 22, 0.14)" : "0 2px 6px rgba(28, 25, 22, 0.06)",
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
  return (
    <div className="studio-node-body" role="button" tabIndex={0} aria-label={`${data.label}: ${data.subtitle}`}>
      <Handle type="target" position={Position.Left} className="studio-handle" />
      <span className="studio-node-kicker" style={{ color: data.mark }}>{data.label}</span>
      {data.expander && <span className="studio-node-meta">{data.expanded ? "Hide" : "Show"}</span>}
      {data.lane && <span className="studio-node-lane">{data.lane}</span>}
      <strong className="studio-node-title">{data.subtitle}</strong>
      {data.meta && <span className="studio-node-meta">{data.meta}</span>}
      {data.source && <span className="studio-node-source">{data.source}</span>}
      {data.status && <span className="studio-node-status">{data.status}</span>}
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

function ConditionsBundle({ study, onOpen }: { study: Study; onOpen: (id: string) => void }) {
  return (
    <div className="inspector stack">
      <header className="stack" style={{ gap: "0.2rem" }}>
        <p className="kicker">Conditions</p>
        <p className="font-semibold">Conditions</p>
      </header>
      <p className="text-sm">Five checks for groups that get it first, on one link into Use.</p>
      {CONDITION_ITEMS.map((item) => (
        <button key={item.id} type="button" className="btn btn-ghost" onClick={() => onOpen(`condition-${item.id}`)}>
          {item.title}
        </button>
      ))}
    </div>
  )
}

const nodeTypes = { layer: LayerNode, frame: GroupFrame }

function toFlowEdge(edge: ReturnType<typeof canvasEdges>[number], _mode: CanvasMode): Edge {
  // Evidence and rationale live on Read (the report), not as edge labels on the Live canvas.
  return {
    id: edge.id,
    source: edge.from,
    target: edge.to,
    animated: edge.evidence === "missing",
    style: {
      stroke: edge.evidence === "broken" ? "#9d4328" : "#8a8a8a",
      strokeWidth: 1.75,
      strokeDasharray: edge.evidence === "assumed" ? "6 4" : undefined,
    },
  }
}

function CanvasBoard({
  study,
  report,
  occupations,
  templates,
  connections,
  balance,
  postAlreadyIn,
  peers = [],
  privacyFloor = 5,
}: {
  study: Study
  report: Report
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  balance: string | null
  postAlreadyIn: boolean
  peers?: BenchmarkPeer[]
  privacyFloor?: number
}) {
  const graph = study.graph
  const locked = Boolean(study.design.locked)
  const search = useSearchParams()
  const faceParam = search.get("face") as CanvasFace | null
  const modeParam = search.get("mode")
  const mode: CanvasMode = canonicalMode(modeParam) ?? defaultMode(study)
  const { run, pending, error, warnings } = useRunner()
  const { screenToFlowPosition, fitView } = useReactFlow()
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (faceParam) {
      const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
      if (match) return match.id
    }
    return graph.nodes.find((node) => node.kind === "investment")?.id ?? null
  })
  const [outline, setOutline] = useState(false)
  const [conditionsOpen, setConditionsOpen] = useState(false)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const pickedRef = useRef<string[]>([])
  const [splitFor, setSplitFor] = useState<string | null>(null)
  const past = useRef<CanvasSnapshot[]>([])
  const future = useRef<CanvasSnapshot[]>([])
  const editing = mode === "build" && !locked

  async function commit(work: () => Promise<import("@/lib/result").ActionResult>) {
    const before = takeSnapshot(study)
    const result = await run(work)
    if (result?.ok) {
      past.current = [...past.current, before].slice(-40)
      future.current = []
    }
    return result
  }

  async function undo() {
    const before = past.current.pop()
    if (!before || !editing) return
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
      setSelectedEdgeId(null)
    }
  }

  useEffect(() => {
    if (!faceParam) return
    const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
    if (match) setSelectedId(match.id)
  }, [faceParam, graph.nodes])

  const initialNodes = useMemo(
    () => canvasNodes(graph).map((node) => toFlowNode(node, node.id === selectedId, mode, study, report)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once
    [],
  )
  const initialEdges = useMemo(() => canvasEdges(graph).map((edge) => toFlowEdge(edge, mode)), [])
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    if (graph.nodes.find((node) => node.id === selectedId)?.kind === "condition") setConditionsOpen(true)
  }, [selectedId, graph.nodes])

  useEffect(() => {
    const conditions = canvasNodes(graph).filter((node) => node.kind === "condition")
    const rest = canvasNodes(graph).filter((node) => node.kind !== "condition")
    const flow = rest.map((node) => toFlowNode(node, pickedRef.current.includes(node.id), mode, study, report))
    if (conditions.length > 0) {
      const anchor = conditions[0]
      const x = anchor.x ?? 312
      const y = anchor.y ?? 36
      flow.push({
        id: "conditions-group",
        type: "layer",
        position: { x, y },
        selected: selectedId === "conditions-group",
        data: {
          label: "Conditions",
          kind: "condition",
          subtitle: "Five checks",
          secondary: true,
          expander: true,
          expanded: conditionsOpen,
          mark: KIND_TONE.condition.mark,
        },
        draggable: false,
        connectable: false,
        initialWidth: 188,
        initialHeight: 72,
        style: {
          border: selectedId === "conditions-group" ? "2px solid #0a0a0a" : "1px dashed #c9c9c9",
          borderRadius: 14,
          background: KIND_TONE.condition.fill,
          width: 188,
          minHeight: 72,
          fontSize: 14,
          padding: "12px 14px",
          boxShadow: selectedId === "conditions-group" ? "0 10px 28px rgba(28, 25, 22, 0.14)" : "0 2px 6px rgba(28, 25, 22, 0.06)",
        },
      })
      if (conditionsOpen) {
        conditions.forEach((node, index) => {
          flow.push(toFlowNode({ ...node, x, y: y + 96 + index * 108 }, pickedRef.current.includes(node.id), mode, study, report))
        })
      }
    }
    const groups = graph.groups ?? []
    const hidden = new Set(groups.filter((group) => group.collapsed).flatMap((group) => group.childIds))
    const visible = flow.filter((node) => !hidden.has(node.id))
    for (const node of visible) {
      const group = groups.find((item) => !item.collapsed && item.childIds.includes(node.id))
      if (!group) continue
      const chain = graph.nodes.find((item) => item.id === node.id)
      node.parentId = group.id
      node.position = { x: (chain?.x ?? 0) - group.x, y: (chain?.y ?? 0) - group.y }
      node.zIndex = 1
    }
    const frames = groups.map((group) => ({
      id: group.id,
      type: "frame" as const,
      position: { x: group.x, y: group.y },
      selected: false,
      draggable: editing,
      selectable: editing,
      connectable: false,
      zIndex: 0,
      style: {
        width: group.collapsed ? 240 : group.width,
        height: group.collapsed ? 84 : group.height,
        background: "transparent",
        border: "1px dashed #b5b5b5",
        borderRadius: 16,
        padding: 0,
      },
      data: {
        title: group.title,
        count: group.childIds.length,
        collapsed: group.collapsed,
        onRename: (title: string) => {
          void commit(() => renameCanvasGroup(study.id, group.id, title))
        },
        onToggle: () => {
          void commit(() => toggleCanvasGroup(study.id, group.id, !group.collapsed))
        },
        onUngroup: () => {
          void commit(() => ungroupCanvas(study.id, group.id))
        },
      },
    }))
    setNodes([...frames, ...visible] as Node[])
    const shownEdges = canvasEdges(graph).filter((edge) => graph.nodes.find((node) => node.id === edge.from)?.kind !== "condition")
    const nextEdges = shownEdges.map((edge) => toFlowEdge(edge, mode))
    const firstUse = graph.nodes.find((node) => node.kind === "use")
    if (conditions.length > 0 && firstUse) {
      nextEdges.push({
        id: "conditions-bundle",
        source: "conditions-group",
        target: firstUse.id,
        style: { stroke: "#8a8a8a", strokeWidth: 1.75 },
      })
    }
    setEdges(nextEdges)
  }, [graph, mode, study, report, conditionsOpen, setNodes, setEdges, editing])

  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null

  const onConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || locked) return
      void commit(() => connectChain(study.id, conn.source!, conn.target!))
    },
    [locked, study.id],
  )

  const onNodeDragStop: OnNodeDrag = useCallback(
    (_event, node) => {
      if (node.id === "conditions-group") return
      if (node.type === "frame") {
        const group = (graph.groups ?? []).find((item) => item.id === node.id)
        if (!group) return
        const dx = node.position.x - group.x
        const dy = node.position.y - group.y
        const positions = group.childIds.flatMap((id) => {
          const child = graph.nodes.find((item) => item.id === id)
          return child ? [{ id, x: (child.x ?? 0) + dx, y: (child.y ?? 0) + dy }] : []
        })
        void commit(() => moveCanvasNodes(study.id, positions, [{ id: group.id, x: node.position.x, y: node.position.y }]))
        return
      }
      const parent = (graph.groups ?? []).find((group) => group.id === node.parentId)
      const x = parent ? parent.x + node.position.x : node.position.x
      const y = parent ? parent.y + node.position.y : node.position.y
      void commit(() => moveChainNode(study.id, node.id, x, y))
    },
    [study],
  )

  const onNodeClick: NodeMouseHandler = useCallback((_event, node) => {
    if (node.type === "frame") return
    if (node.id === "conditions-group") setConditionsOpen((open) => !open)
    setSelectedId(node.id)
    setSelectedEdgeId(null)
  }, [])

  const onEdgeClick = useCallback((_: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id)
    setSelectedId(null)
  }, [])

  const onPaneClick = useCallback(() => {
    setSelectedId(null)
    setSelectedEdgeId(null)
  }, [])

  const onEdgeDoubleClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      if (locked) return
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

  function onDragStart(event: React.DragEvent, kind: CanvasKind) {
    event.dataTransfer.setData("application/harrier-kind", kind)
    event.dataTransfer.effectAllowed = "move"
  }

  function onDragOver(event: React.DragEvent) {
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  }

  function paletteFace(kind: CanvasKind): CanvasFace {
    if (kind === "investment") return "start"
    if (kind === "outcome") return "metrics"
    if (kind === "value" || kind === "verdict") return "results"
    return "people"
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault()
    const kind = event.dataTransfer.getData("application/harrier-kind") as CanvasKind
    if (locked && kind !== "outcome") return
    if (!CANVAS_PALETTE.some((item) => item.kind === kind)) return
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    void commit(async () => {
      const result = await addCanvasNode(study.id, paletteFace(kind), position.x, position.y)
      if (result.ok && result.nodeId) setSelectedId(result.nodeId)
      return result
    })
  }

  function tidy() {
    if (locked) return
    const next = tidyLayout(study.graph.nodes)
    void commit(async () => {
      for (const node of next) {
        if (node.x == null || node.y == null) continue
        await moveChainNode(study.id, node.id, node.x, node.y)
      }
      return { ok: true as const }
    })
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

  const detail = selectedEdgeId ? (
    <LinkInspector study={study} edgeId={selectedEdgeId} />
  ) : selectedId === "conditions-group" ? (
    <ConditionsBundle
      study={study}
      onOpen={(id) => {
        setConditionsOpen(true)
        setSelectedId(id)
      }}
    />
  ) : selected ? (
    <NodeInspector study={study} node={selected} report={report} mode={mode} occupations={occupations} connections={connections} />
  ) : (
    <p className="text-sm text-muted">Nothing selected</p>
  )

  if (mode === "report") {
    return (
      <StudyWorkspace study={study} report={report} detailOpen={false}>
        <StudioRead study={study} report={report} peers={peers} privacyFloor={privacyFloor} />
      </StudyWorkspace>
    )
  }

  return (
    <StudyWorkspace
      study={study}
      report={report}
      onSelectNode={selectNode}
      detail={detail}
      detailOpen={Boolean(selected || selectedEdgeId)}
    >
      <div className="studio-canvas-tools no-print">
        <div className="studio-palette">
          {CANVAS_PALETTE.map((item) => (
            <div
              key={item.kind}
              className="studio-palette-item"
              draggable={!locked || item.kind === "outcome"}
              onDragStart={(event) => onDragStart(event, item.kind)}
              style={{ background: KIND_TONE[item.kind].fill, color: KIND_TONE[item.kind].mark, boxShadow: `inset 3px 0 0 ${KIND_TONE[item.kind].mark}` }}
              title={item.hint}
            >
              <strong>{item.label}</strong>
            </div>
          ))}
        </div>
        <div className="row">
          {!locked && (
            <UploadButton label="Add teams from a file" disabled={pending} onFile={(csv) => run(() => uploadOrg(study.id, csv))} />
          )}
          <button type="button" className="icon-btn" aria-label="Fit to screen" title="Fit to screen" onClick={() => fitView({ padding: 0.22, maxZoom: 0.9, duration: 200 })}>
            <Icon name="fit" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Tidy up" title="Tidy up" disabled={pending || locked} onClick={tidy}>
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

      <div className="studio-flow" onDragOver={onDragOver} onDrop={onDrop}>
        {editing && picked.length >= 2 && (
          <CanvasToolbar
            showMerge={sameArmAndRole(study, picked)}
            onGroup={() => void commit(() => groupCanvasNodes(study.id, picked))}
            onDuplicate={() => void commit(() => duplicateCanvasNodes(study.id, picked))}
            onDelete={() => void commit(() => deleteCanvasNodes(study.id, picked))}
            onAlign={(alignMode) => void commit(() => alignCanvas(study.id, picked, alignMode))}
            onMerge={() => void commit(() => mergeCanvasPeople(study.id, picked))}
          />
        )}
        {editing && picked.length === 1 && graph.nodes.find((node) => node.id === picked[0])?.kind === "people" && (
          <SplitBar onSplit={() => setSplitFor(picked[0])} />
        )}
        {!locked && study.teams.length === 0 && (
          <div className="canvas-empty">
            <p>No groups on this study yet.</p>
            <button type="button" className="btn" disabled={pending} onClick={() => run(() => useSampleOrg(study.id))}>
              Load a sample org
            </button>
          </div>
        )}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onNodeDragStop={onNodeDragStop}
          onEdgeClick={onEdgeClick}
          onEdgeDoubleClick={onEdgeDoubleClick}
          onPaneClick={onPaneClick}
          onSelectionChange={onSelectionChange}
          selectionOnDrag={editing}
          panOnDrag={editing ? [1, 2] : true}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode="Shift"
          selectionKeyCode={null}
          deleteKeyCode={null}
          fitView
          fitViewOptions={{ padding: 0.22, maxZoom: 0.9 }}
          panOnScroll
          minZoom={0.4}
          maxZoom={1.4}
          nodesDraggable={!locked}
          nodesConnectable={!locked}
          edgesReconnectable={!locked}
          proOptions={{ hideAttribution: true }}
        >
          <MiniMap pannable zoomable />
          <Controls showInteractive={false} />
          <Background gap={22} size={1} color="#d9d9d9" />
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
      <Status error={error} warnings={warnings} />
      {splitFor && graph.nodes.find((node) => node.id === splitFor)?.kind === "people" && (
        <SplitDialog
          node={graph.nodes.find((node) => node.id === splitFor)!}
          floor={study.privacyFloor}
          pending={pending}
          error={error}
          onClose={() => setSplitFor(null)}
          onSplit={(parts) => {
            void commit(() => splitCanvasPeople(study.id, splitFor, parts))
          }}
        />
      )}
    </StudyWorkspace>
  )
}

export function StudyCanvas(props: {
  study: Study
  report: Report
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  balance: string | null
  postAlreadyIn: boolean
  peers?: BenchmarkPeer[]
  privacyFloor?: number
}) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  )
}

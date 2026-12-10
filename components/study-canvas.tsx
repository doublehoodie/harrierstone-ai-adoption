"use client"

import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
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
import { useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  addCanvasNode,
  connectChain,
  disconnectChain,
  moveChainNode,
  removeCanvasNode,
  uploadOrg,
  useSampleOrg,
} from "@/app/actions"
import { LinkInspector, NodeInspector } from "@/components/node-inspector"
import { Icon } from "@/components/icon"
import { StudioRead } from "@/components/studio-read"
import { StudyWorkspace } from "@/components/study-workspace"
import { Status, UploadButton, useRunner } from "@/components/use-runner"
import { sourceFaceLabel } from "@/lib/node-source"
import {
  CANVAS_PALETTE,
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
          ? node.met === true
            ? "Yes"
            : node.met === false
              ? "No"
              : "?"
          : node.kind === "outcome" && study.metrics.find((metric) => metric.id === node.metricId)?.addedAfterGoLive
            ? "Added after go-live"
            : node.kind === "people" && node.headcount
              ? `${node.headcount} people`
              : undefined,
      source: node.kind === "investment" || node.kind === "people" || node.kind === "use" || node.kind === "outcome" ? sourceFaceLabel(study, node) : undefined,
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

function LayerNode({ data }: { data: LayerNodeData }) {
  return (
    <div className="studio-node-body">
      <Handle type="target" position={Position.Left} className="studio-handle" />
      <span className="studio-node-kicker" style={{ color: data.mark }}>{data.label}</span>
      {data.lane && <span className="studio-node-lane">{data.lane}</span>}
      <strong className="studio-node-title">{data.subtitle}</strong>
      {data.meta && <span className="studio-node-meta">{data.meta}</span>}
      {data.source && <span className="studio-node-source">{data.source}</span>}
      {data.status && <span className="studio-node-status">{data.status}</span>}
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

const nodeTypes = { layer: LayerNode }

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
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)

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
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    setNodes(canvasNodes(graph).map((node) => toFlowNode(node, node.id === selectedId, mode, study, report)))
    setEdges(canvasEdges(graph).map((edge) => toFlowEdge(edge, mode)))
  }, [graph, selectedId, mode, study, report, setNodes, setEdges])

  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null

  const onConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || locked) return
      run(async () => connectChain(study.id, conn.source!, conn.target!))
    },
    [locked, run, study.id],
  )

  const onNodeDragStop: OnNodeDrag = useCallback(
    (_event, node) => {
      run(async () => moveChainNode(study.id, node.id, node.position.x, node.position.y))
    },
    [run, study.id],
  )

  const onNodeClick: NodeMouseHandler = useCallback((_event, node) => {
    setSelectedId(node.id)
    setSelectedEdgeId(null)
  }, [])

  function removeEdge(edgeId: string) {
    if (locked) return
    run(async () => disconnectChain(study.id, edgeId))
  }

  function removeSelected() {
    const addedLater = selected?.kind === "outcome" && study.metrics.some((metric) => metric.id === selected.metricId && metric.addedAfterGoLive)
    if (!selectedId || (locked && !addedLater)) return
    run(async () => {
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
    run(async () => {
      const result = await addCanvasNode(study.id, paletteFace(kind), position.x, position.y)
      if (result.ok && result.nodeId) setSelectedId(result.nodeId)
      return result
    })
  }

  function tidy() {
    if (locked) return
    const next = tidyLayout(study.graph.nodes)
    run(async () => {
      for (const node of next) {
        if (node.x == null || node.y == null) continue
        await moveChainNode(study.id, node.id, node.x, node.y)
      }
      return { ok: true as const }
    })
  }

  const detail = selectedEdgeId ? (
    <LinkInspector study={study} edgeId={selectedEdgeId} />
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
          onEdgeClick={(_, edge) => {
            setSelectedEdgeId(edge.id)
            setSelectedId(null)
          }}
          onEdgeDoubleClick={(_, edge) => removeEdge(edge.id)}
          onPaneClick={() => {
            setSelectedId(null)
            setSelectedEdgeId(null)
          }}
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

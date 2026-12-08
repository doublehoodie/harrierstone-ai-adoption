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
import { useCallback, useEffect, useMemo, useState, useActionState } from "react"
import { useSearchParams } from "next/navigation"
import {
  addCanvasNode,
  connectChain,
  disconnectChain,
  moveChainNode,
  removeCanvasNode,
  setValueConversion,
} from "@/app/actions"
import {
  BaselinePanel,
  ConditionsPanel,
  DesignPanel,
  MeasurePanel,
  OutcomesPanel,
  RolesPanel,
  SetupForm,
} from "@/components/client"
import { StudyWorkspace } from "@/components/study-workspace"
import { Status, useRunner } from "@/components/use-runner"
import {
  CANVAS_FACES,
  canvasEdges,
  canvasNodes,
  faceLabel,
  faceOf,
  type CanvasFace,
} from "@/lib/chain"
import type { Report } from "@/lib/analysis"
import type { Occupation } from "@/lib/ontology"
import type { Study, Template } from "@/lib/types"
import type { Connection as SourceConnection } from "@/lib/workspace"

type FaceNodeData = {
  label: string
  face: CanvasFace
  kind: string
  subtitle: string
}

function faceColor(face: CanvasFace): string {
  if (face === "start") return "#e8eef5"
  if (face === "people") return "#f3ebe1"
  if (face === "metrics") return "#f0eee4"
  return "#ebe6f2"
}

function toFlowNode(node: Study["graph"]["nodes"][number], selected: boolean): Node<FaceNodeData> {
  const face = faceOf(node.kind) ?? "start"
  return {
    id: node.id,
    type: "face",
    position: { x: node.x ?? 0, y: node.y ?? 0 },
    selected,
    data: {
      label: faceLabel(face),
      face,
      kind: node.kind,
      subtitle: node.title,
    },
    draggable: true,
    connectable: true,
    style: {
      border: selected ? "2px solid #243a55" : "1px solid #c9cdd4",
      borderRadius: 12,
      background: faceColor(face),
      width: 220,
      fontSize: 13,
      padding: 12,
      boxShadow: selected ? "0 8px 24px rgba(28, 25, 22, 0.12)" : "0 1px 2px rgba(28, 25, 22, 0.04)",
    },
  }
}

function FaceNode({ data }: { data: FaceNodeData }) {
  return (
    <div className="stack" style={{ gap: "0.2rem", position: "relative" }}>
      <Handle type="target" position={Position.Left} className="studio-handle" />
      <span className="studio-node-kicker">{data.label}</span>
      <strong className="studio-node-title">{data.subtitle}</strong>
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

const nodeTypes = { face: FaceNode }

function toFlowEdge(edge: ReturnType<typeof canvasEdges>[number]): Edge {
  return {
    id: edge.id,
    source: edge.from,
    target: edge.to,
    animated: edge.evidence === "missing",
    label: edge.evidence === "missing" ? undefined : edge.evidence,
    style: { stroke: "#8a8f98", strokeWidth: 1.5 },
  }
}

function ValuePanel({ study }: { study: Study }) {
  const value = study.graph.nodes.find((node) => node.kind === "value")
  const conversion = value?.conversion ?? { kind: "none" as const }
  const [state, action, pending] = useActionState(setValueConversion, null)
  const rate = conversion.kind === "rate" ? conversion : null
  return (
    <form action={action} className="stack">
      <h2 className="font-semibold">Value</h2>
      <input type="hidden" name="id" value={study.id} />
      <label className="field">
        <span>How value is read</span>
        <select className="input" name="kind" defaultValue={conversion.kind}>
          <option value="none">Not converted to money</option>
          <option value="dollars">Already in dollars</option>
          <option value="rate">Convert with a rate you supply</option>
        </select>
      </label>
      <div className="grid-2">
        <label className="field">
          <span>Rate amount</span>
          <input className="input" name="amount" type="number" min={0.01} step={0.01} defaultValue={rate?.amount ?? ""} />
        </label>
        <label className="field">
          <span>Unit</span>
          <input className="input" name="unit" defaultValue={rate?.unit ?? "hour"} />
        </label>
        <label className="field">
          <span>Source</span>
          <input className="input" name="source" defaultValue={rate?.source ?? ""} />
        </label>
        <label className="field">
          <span>Owner</span>
          <input className="input" name="owner" defaultValue={rate?.owner ?? ""} />
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input" name="date" type="date" defaultValue={rate?.date?.slice(0, 10) ?? ""} />
        </label>
      </div>
      <p className="form-note">HarrierStone never invents a dollar rate.</p>
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      <button className="btn btn-ghost" disabled={pending || study.design.locked} type="submit">
        Save value
      </button>
    </form>
  )
}

function DetailBody({
  study,
  selectedFace,
  occupations,
  templates,
  connections,
  balance,
  postAlreadyIn,
  report,
}: {
  study: Study
  selectedFace: CanvasFace | null
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  balance: string | null
  postAlreadyIn: boolean
  report: Report
}) {
  if (!selectedFace) {
    return <p className="text-sm text-muted">Select a node on the canvas to edit it here.</p>
  }
  if (selectedFace === "start") {
    return (
      <div className="stack">
        <SetupForm study={study} />
        <DesignPanel study={study} balance={balance} postAlreadyIn={postAlreadyIn} />
      </div>
    )
  }
  if (selectedFace === "people") {
    return (
      <div className="stack">
        <RolesPanel study={study} occupations={occupations} />
        <ConditionsPanel study={study} />
      </div>
    )
  }
  if (selectedFace === "metrics") {
    return (
      <div className="stack">
        <OutcomesPanel study={study} templates={templates} />
        <BaselinePanel study={study} connections={connections} />
        <MeasurePanel study={study} connections={connections} />
      </div>
    )
  }
  return (
    <div className="stack">
      <ValuePanel study={study} />
      <article className="stack">
        <h2 className="font-semibold">Chain reading</h2>
        <p className="text-sm">
          {report.chain.reason ? (
            <>
              <strong>{report.chain.label}.</strong> {report.chain.detail}
            </>
          ) : (
            "The reason appears once this rollout reaches keep, expand, or cut."
          )}
        </p>
      </article>
    </div>
  )
}

function CanvasBoard({
  study,
  report,
  occupations,
  templates,
  connections,
  balance,
  postAlreadyIn,
}: {
  study: Study
  report: Report
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  balance: string | null
  postAlreadyIn: boolean
}) {
  const graph = study.graph
  const locked = Boolean(study.design.locked)
  const search = useSearchParams()
  const faceParam = search.get("face") as CanvasFace | null
  const { run, pending, error, warnings } = useRunner()
  const { screenToFlowPosition, fitView } = useReactFlow()
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (faceParam && CANVAS_FACES.some((item) => item.face === faceParam)) {
      const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
      if (match) return match.id
    }
    return graph.nodes.find((node) => node.kind === "investment")?.id ?? null
  })
  const [outline, setOutline] = useState(false)

  function selectFace(face: string) {
    const match = graph.nodes.find((node) => faceOf(node.kind) === face)
    if (match) setSelectedId(match.id)
  }

  useEffect(() => {
    if (!faceParam || !CANVAS_FACES.some((item) => item.face === faceParam)) return
    const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
    if (match) setSelectedId(match.id)
  }, [faceParam, graph.nodes])

  const initialNodes = useMemo(
    () => canvasNodes(graph).map((node) => toFlowNode(node, node.id === selectedId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once
    [],
  )
  const initialEdges = useMemo(() => canvasEdges(graph).map(toFlowEdge), [])
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    setNodes(canvasNodes(graph).map((node) => toFlowNode(node, node.id === selectedId)))
    setEdges(canvasEdges(graph).map(toFlowEdge))
  }, [graph, selectedId, setNodes, setEdges])

  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null
  const selectedFace = selected ? faceOf(selected.kind) : null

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
  }, [])

  function removeEdge(edgeId: string) {
    if (locked) return
    run(async () => disconnectChain(study.id, edgeId))
  }

  function removeSelected() {
    if (!selectedId || locked) return
    run(async () => {
      const result = await removeCanvasNode(study.id, selectedId)
      if (result.ok) setSelectedId(null)
      return result
    })
  }

  function onDragStart(event: React.DragEvent, face: CanvasFace) {
    event.dataTransfer.setData("application/harrier-face", face)
    event.dataTransfer.effectAllowed = "move"
  }

  function onDragOver(event: React.DragEvent) {
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault()
    if (locked) return
    const face = event.dataTransfer.getData("application/harrier-face") as CanvasFace
    if (!CANVAS_FACES.some((item) => item.face === face)) return
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    run(async () => {
      const result = await addCanvasNode(study.id, face, position.x, position.y)
      if (result.ok && result.nodeId) setSelectedId(result.nodeId)
      return result
    })
  }

  const detail = (
    <DetailBody
      study={study}
      selectedFace={selectedFace}
      occupations={occupations}
      templates={templates}
      connections={connections}
      balance={balance}
      postAlreadyIn={postAlreadyIn}
      report={report}
    />
  )

  return (
    <StudyWorkspace study={study} report={report} onSelectFace={selectFace} detail={detail}>
      <div className="studio-canvas-tools no-print">
        <div className="studio-palette">
          {CANVAS_FACES.map((item) => (
            <div
              key={item.face}
              className="studio-palette-item"
              draggable={!locked}
              onDragStart={(event) => onDragStart(event, item.face)}
              style={{ background: faceColor(item.face) }}
              title={item.hint}
            >
              <strong>{item.label}</strong>
            </div>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={() => fitView({ padding: 0.2, duration: 200 })}>
            Fit to screen
          </button>
          <button type="button" className={outline ? "btn" : "btn btn-ghost"} onClick={() => setOutline((value) => !value)}>
            Outline
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || locked || !selected || selected.kind === "investment" || selected.kind === "value"}
            onClick={removeSelected}
          >
            Remove
          </button>
        </div>
      </div>

      <div className="studio-flow" onDragOver={onDragOver} onDrop={onDrop}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onNodeDragStop={onNodeDragStop}
          onEdgeDoubleClick={(_, edge) => removeEdge(edge.id)}
          onPaneClick={() => setSelectedId(null)}
          fitView
          panOnScroll
          minZoom={0.25}
          nodesDraggable={!locked}
          nodesConnectable={!locked}
          edgesReconnectable={!locked}
          proOptions={{ hideAttribution: true }}
        >
          <MiniMap pannable zoomable />
          <Controls showInteractive={false} />
          <Background gap={22} size={1} color="#d8d6d0" />
        </ReactFlow>
      </div>

      {outline && (
        <nav className="studio-outline" aria-label="Chain outline">
          <h2 className="font-semibold">Outline</h2>
          <ul>
            {canvasNodes(graph).map((node) => (
              <li key={node.id}>
                <button type="button" className={node.id === selectedId ? "on" : undefined} onClick={() => setSelectedId(node.id)}>
                  {faceLabel(faceOf(node.kind) ?? "start")}: {node.title}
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
}) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  )
}

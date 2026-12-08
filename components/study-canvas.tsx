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
import { Suspense, useCallback, useEffect, useMemo, useState, useActionState } from "react"
import { useSearchParams } from "next/navigation"
import {
  addCanvasNode,
  connectChain,
  disconnectChain,
  lockAndGoLive,
  moveChainNode,
  removeCanvasNode,
  setValueConversion,
} from "@/app/actions"
import { ChecklistPanel } from "@/components/checklist-panel"
import {
  BaselinePanel,
  ConditionsPanel,
  DesignPanel,
  MeasurePanel,
  OutcomesPanel,
  RolesPanel,
  SetupForm,
} from "@/components/client"
import { Status, useRunner } from "@/components/use-runner"
import {
  CANVAS_FACES,
  canvasEdges,
  canvasNodes,
  faceLabel,
  faceOf,
  type CanvasFace,
} from "@/lib/chain"
import { requiredChecklistGaps, studyChecklist } from "@/lib/checklist"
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
  if (face === "start") return "#e4eef8"
  if (face === "people") return "#f8efe4"
  if (face === "metrics") return "#f6f2e2"
  return "#ece4f8"
}

function toFlowNode(node: Study["graph"]["nodes"][number], selected: boolean): Node<FaceNodeData> {
  const face = faceOf(node.kind) ?? "start"
  return {
    id: node.id,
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
      border: selected ? "2px solid #1f3a5f" : "1px solid #d8d8db",
      borderRadius: 10,
      background: faceColor(face),
      width: 200,
      fontSize: 13,
      padding: 10,
    },
  }
}

function FaceNode({ data }: { data: FaceNodeData }) {
  return (
    <div className="stack" style={{ gap: "0.15rem", position: "relative" }}>
      <Handle type="target" position={Position.Left} />
      <strong>{data.label}</strong>
      <span className="text-xs text-muted">{data.subtitle}</span>
      <Handle type="source" position={Position.Right} />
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
    label: edge.evidence === "missing" ? "link" : edge.evidence,
  }
}

function ValuePanel({ study }: { study: Study }) {
  const value = study.graph.nodes.find((node) => node.kind === "value")
  const conversion = value?.conversion ?? { kind: "none" as const }
  const [state, action, pending] = useActionState(setValueConversion, null)
  const rate = conversion.kind === "rate" ? conversion : null
  return (
    <form action={action} className="card stack">
      <h2 className="font-semibold">Results</h2>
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
          <input className="input" name="amount" type="number" min={0.01} step={0.01} defaultValue={rate?.amount ?? ""} placeholder="Only if using a rate" />
        </label>
        <label className="field">
          <span>Unit</span>
          <input className="input" name="unit" defaultValue={rate?.unit ?? "hour"} />
        </label>
        <label className="field">
          <span>Source</span>
          <input className="input" name="source" defaultValue={rate?.source ?? ""} placeholder="Finance note, payroll export…" />
        </label>
        <label className="field">
          <span>Owner</span>
          <input className="input" name="owner" defaultValue={rate?.owner ?? ""} placeholder="Who stands behind this rate" />
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input" name="date" type="date" defaultValue={rate?.date?.slice(0, 10) ?? ""} />
        </label>
      </div>
      <p className="form-note">HarrierStone never invents a dollar rate. Leave value unconverted when finance has not supplied one.</p>
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      {state?.ok && <p className="form-note">Saved.</p>}
      <button className="btn btn-ghost" disabled={pending || study.design.locked} type="submit">
        Save value
      </button>
    </form>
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
  const requiredGaps = requiredChecklistGaps(study)
  const checklist = studyChecklist(study)
  const search = useSearchParams()
  const faceParam = search.get("face") as CanvasFace | null
  const { run, pending, error, warnings } = useRunner()
  const { screenToFlowPosition } = useReactFlow()
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (faceParam && CANVAS_FACES.some((item) => item.face === faceParam)) {
      const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
      if (match) return match.id
    }
    return graph.nodes.find((node) => node.kind === "investment")?.id ?? null
  })
  const [showChecklist, setShowChecklist] = useState(false)

  function selectFace(face: CanvasFace) {
    const match = graph.nodes.find((node) => faceOf(node.kind) === face)
    if (match) setSelectedId(match.id)
    setShowChecklist(false)
  }

  useEffect(() => {
    if (!faceParam || !CANVAS_FACES.some((item) => item.face === faceParam)) return
    const match = graph.nodes.find((node) => faceOf(node.kind) === faceParam)
    if (match) setSelectedId(match.id)
  }, [faceParam, graph.nodes])

  const initialNodes = useMemo(
    () =>
      canvasNodes(graph).map((node) => ({
        ...toFlowNode(node, node.id === selectedId),
        type: "face" as const,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once; sync via effect when study graph changes
    [],
  )
  const initialEdges = useMemo(() => canvasEdges(graph).map(toFlowEdge), [])
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    setNodes(canvasNodes(graph).map((node) => ({ ...toFlowNode(node, node.id === selectedId), type: "face" as const })))
    setEdges(canvasEdges(graph).map(toFlowEdge))
  }, [graph, selectedId, setNodes, setEdges])

  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null
  const selectedFace = selected ? faceOf(selected.kind) : null

  const onConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || locked) return
      run(async () => {
        const result = await connectChain(study.id, conn.source!, conn.target!)
        return result
      })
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

  return (
    <div className="stack">
      <header className="row justify-between">
        <div>
          <h1 className="screen-title">Canvas</h1>
          <p className="screen-note">Drag Start → People → Metrics → Results. Click a node to edit it. Positions are saved.</p>
        </div>
        <div className="row">
          <button className="btn btn-ghost" disabled={pending || locked || !selected || selected.kind === "investment" || selected.kind === "value"} onClick={removeSelected}>
            Remove node
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => setShowChecklist((open) => !open)}>
            {showChecklist ? "Hide checklist" : "Checklist"}
          </button>
          <button className="btn" disabled={pending || locked || requiredGaps.length > 0} onClick={() => run(() => lockAndGoLive(study.id))}>
            {locked ? "Locked" : "Lock and go live"}
          </button>
        </div>
      </header>

      <div className="row" style={{ gap: "0.75rem", flexWrap: "wrap" }}>
        {CANVAS_FACES.map((item) => (
          <div
            key={item.face}
            className="card"
            draggable={!locked}
            onDragStart={(event) => onDragStart(event, item.face)}
            style={{
              cursor: locked ? "default" : "grab",
              padding: "0.65rem 0.9rem",
              background: faceColor(item.face),
              minWidth: 140,
            }}
            title={item.hint}
          >
            <strong>{item.label}</strong>
            <p className="text-xs text-muted">{item.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="card stack" style={{ minHeight: 560 }}>
          <div style={{ height: 520 }} onDragOver={onDragOver} onDrop={onDrop}>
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
              nodesDraggable={!locked}
              nodesConnectable={!locked}
              edgesReconnectable={!locked}
            >
              <MiniMap zoomable pannable />
              <Controls />
              <Background />
            </ReactFlow>
          </div>
          <p className="form-note">Drag a step from the palette onto the board. Double-click a link to remove it. The canvas is read-only after lock.</p>
        </section>

        <section className="stack">
          {showChecklist ? (
            <ChecklistPanel study={study} onSelectFace={selectFace} />
          ) : (
            <article className="card stack">
              <h2 className="font-semibold">Checklist</h2>
              {requiredGaps.length === 0 ? (
                <p className="text-sm">Required steps are complete. Recommended items still help a reliable study.</p>
              ) : (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {checklist
                    .filter((item) => item.kind === "required" && !item.done)
                    .map((item) => (
                      <li key={item.id}>
                        <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => selectFace(item.face)}>
                          {item.label}: {item.detail}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => setShowChecklist(true)}>
                Open full checklist
              </button>
            </article>
          )}

          {!selectedFace && !showChecklist && (
            <article className="card stack">
              <h2 className="font-semibold">Edit a node</h2>
              <p className="text-sm">Click Start, People, Metrics, or Results on the canvas to open its panel.</p>
            </article>
          )}

          {selectedFace === "start" && (
            <div className="stack">
              <article className="card stack">
                <h2 className="font-semibold">Start</h2>
                <SetupForm study={study} />
              </article>
              <DesignPanel study={study} balance={balance} postAlreadyIn={postAlreadyIn} />
            </div>
          )}

          {selectedFace === "people" && (
            <div className="stack">
              <article className="card stack">
                <h2 className="font-semibold">People</h2>
                <p className="form-note">Use sits with the people who got the tool. Confirm the use bar when you confirm groups.</p>
              </article>
              <RolesPanel study={study} occupations={occupations} />
              <ConditionsPanel study={study} />
            </div>
          )}

          {selectedFace === "metrics" && (
            <div className="stack">
              <OutcomesPanel study={study} templates={templates} />
              <BaselinePanel study={study} connections={connections} />
              <MeasurePanel study={study} connections={connections} />
            </div>
          )}

          {selectedFace === "results" && (
            <div className="stack">
              <ValuePanel study={study} />
              <article className="card stack">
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
          )}

          <Status error={error} warnings={warnings} />
        </section>
      </div>
    </div>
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
      <Suspense fallback={<p className="screen-note">Loading the canvas…</p>}>
        <CanvasBoard {...props} />
      </Suspense>
    </ReactFlowProvider>
  )
}

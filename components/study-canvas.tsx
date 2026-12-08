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
  renameChainNode,
  setJoinsValueTotal,
  setValueConversion,
  updateChainEdge,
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
  CANVAS_PALETTE,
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
import { defaultMode, isCanvasMode, type CanvasMode } from "@/lib/status"
import type { ChainNode, Study, Template } from "@/lib/types"
import type { Connection as SourceConnection } from "@/lib/workspace"

type LayerNodeData = {
  label: string
  kind: ChainNode["kind"]
  subtitle: string
  secondary: boolean
  lane?: string
  status?: string | null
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

function kindColor(kind: ChainNode["kind"], arm?: ChainNode["arm"]): string {
  if (kind === "investment") return "#e8eef5"
  if (kind === "people" && arm === "control") return "#eef1f4"
  if (kind === "people") return "#f3ebe1"
  if (kind === "use") return "#e5f0ea"
  if (kind === "outcome") return "#f0eee4"
  if (kind === "value") return "#ebe6f2"
  if (kind === "verdict") return "#e7edf4"
  if (kind === "condition" || kind === "experience") return "#f7f5f1"
  return "#f4f4f5"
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
      subtitle: node.kind === "people" && node.headcount ? `${node.title} · ${node.headcount}` : node.title,
      secondary,
      lane,
      status: mode === "live" || mode === "read" ? liveStatusFor(node, study, report) : null,
    },
    draggable: true,
    connectable: true,
    style: {
      border: selected ? "2px solid #243a55" : secondary ? "1px dashed #c9cdd4" : "1px solid #c9cdd4",
      borderRadius: 14,
      background: kindColor(node.kind, node.arm),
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
      <span className="studio-node-kicker">{data.label}</span>
      {data.lane && <span className="studio-node-lane">{data.lane}</span>}
      <strong className="studio-node-title">{data.subtitle}</strong>
      {data.status && <span className="studio-node-status">{data.status}</span>}
      <Handle type="source" position={Position.Right} className="studio-handle" />
    </div>
  )
}

const nodeTypes = { layer: LayerNode }

function evidenceLabel(evidence: NonNullable<ReturnType<typeof canvasEdges>[number]["evidence"]>): string {
  if (evidence === "measured") return "Measured"
  if (evidence === "assumed") return "Assumed"
  if (evidence === "broken") return "Broken"
  return "Missing"
}

function toFlowEdge(edge: ReturnType<typeof canvasEdges>[number], mode: CanvasMode): Edge {
  // Rationale lives in the detail panel — long labels crowd the diagram.
  const label = mode === "read" && edge.evidence ? evidenceLabel(edge.evidence) : undefined
  return {
    id: edge.id,
    source: edge.from,
    target: edge.to,
    animated: edge.evidence === "missing",
    label,
    labelStyle: { fontSize: 11, fill: "#5e5a54", fontWeight: 600 },
    labelBgStyle: { fill: "#fcfbf9", fillOpacity: 0.92 },
    labelBgPadding: [4, 6] as [number, number],
    labelBgBorderRadius: 4,
    style: {
      stroke: edge.evidence === "broken" ? "#9d4328" : "#8a8f98",
      strokeWidth: 1.75,
      strokeDasharray: edge.evidence === "assumed" ? "6 4" : undefined,
    },
  }
}

function RenameField({ studyId, nodeId, title, locked }: { studyId: string; nodeId: string; title: string; locked: boolean }) {
  const { run, pending, error } = useRunner()
  const [value, setValue] = useState(title)
  useEffect(() => setValue(title), [title])
  return (
    <div className="stack" style={{ gap: "0.4rem" }}>
      <label className="field">
        <span>Name on the canvas</span>
        <input className="input" value={value} disabled={locked || pending} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={locked || pending || value.trim() === title}
        onClick={() => run(() => renameChainNode(studyId, nodeId, value))}
      >
        Save name
      </button>
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}

function EdgePanel({ study, edgeId }: { study: Study; edgeId: string }) {
  const edge = study.graph.edges.find((item) => item.id === edgeId)
  const [state, action, pending] = useActionState(updateChainEdge, null)
  if (!edge) return <p className="text-sm text-muted">That link is gone.</p>
  const from = study.graph.nodes.find((node) => node.id === edge.from)
  const to = study.graph.nodes.find((node) => node.id === edge.to)
  return (
    <form action={action} className="stack">
      <h2 className="font-semibold">Link</h2>
      <p className="text-sm text-muted">
        {from?.title ?? edge.from} → {to?.title ?? edge.to}
      </p>
      <input type="hidden" name="id" value={study.id} />
      <input type="hidden" name="edgeId" value={edge.id} />
      <label className="field">
        <span>Why this link</span>
        <input className="input" name="rationale" defaultValue={edge.rationale ?? ""} placeholder="Why we expect this use to move this outcome" />
      </label>
      <label className="field">
        <span>Tasks (comma-separated; ontology or O*NET)</span>
        <input className="input" name="tasks" defaultValue={(edge.taskIds ?? []).join(", ")} placeholder="Draft a job description, Screen notes" />
      </label>
      <p className="form-note">Task source shows on the role map as Ontology or O*NET. Links stay editable until lock.</p>
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      <button className="btn btn-ghost" disabled={pending || study.design.locked} type="submit">
        Save link
      </button>
    </form>
  )
}

function ValuePanel({ study, nodeId }: { study: Study; nodeId?: string }) {
  const value =
    study.graph.nodes.find((node) => node.kind === "value" && node.id === nodeId) ??
    study.graph.nodes.find((node) => node.kind === "value" && node.metricId === study.primaryMetricId) ??
    study.graph.nodes.find((node) => node.kind === "value")
  const conversion = value?.conversion ?? { kind: "none" as const }
  const [state, action, pending] = useActionState(setValueConversion, null)
  const { run, pending: joinPending } = useRunner()
  const rate = conversion.kind === "rate" ? conversion : null
  return (
    <form action={action} className="stack">
      <h2 className="font-semibold">Value</h2>
      {value && <RenameField studyId={study.id} nodeId={value.id} title={value.title} locked={study.design.locked} />}
      <input type="hidden" name="id" value={study.id} />
      <input type="hidden" name="metricId" value={value?.metricId ?? study.primaryMetricId ?? ""} />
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
      <p className="form-note">HarrierStone never invents a dollar rate. Values are not added together unless you mark them as not overlapping.</p>
      {value && value.metricId !== study.primaryMetricId && (
        <label className="row text-sm">
          <input
            type="checkbox"
            checked={Boolean(value.joinsValueTotal)}
            disabled={study.design.locked || joinPending}
            onChange={(event) => run(() => setJoinsValueTotal(study.id, value.id, event.target.checked))}
          />
          This value does not overlap the primary — include it in a total
        </label>
      )}
      {state && !state.ok && <p className="form-error">{state.error}</p>}
      <button className="btn btn-ghost" disabled={pending || study.design.locked} type="submit">
        Save value
      </button>
    </form>
  )
}

function DetailBody({
  study,
  selected,
  selectedFace,
  selectedEdgeId,
  occupations,
  templates,
  connections,
  balance,
  postAlreadyIn,
  report,
}: {
  study: Study
  selected: ChainNode | null
  selectedFace: CanvasFace | null
  selectedEdgeId: string | null
  occupations: Occupation[]
  templates: Template[]
  connections: Record<string, SourceConnection>
  balance: string | null
  postAlreadyIn: boolean
  report: Report
}) {
  if (selectedEdgeId) return <EdgePanel study={study} edgeId={selectedEdgeId} />
  if (!selectedFace || !selected) {
    return <p className="text-sm text-muted">Select a node or link on the canvas to edit it here.</p>
  }
  if (selected.kind === "verdict") {
    return (
      <div className="stack">
        <h2 className="font-semibold">Verdict</h2>
        <p className="text-sm">
          {report.chain.reason ? (
            <>
              <strong>{report.chain.label}.</strong> {report.chain.detail}
            </>
          ) : (
            "Keep, expand, or cut appears here once the window can be read. Withheld readings stay in plain language."
          )}
        </p>
        {report.chain.valueLine && <p className="text-sm">{report.chain.valueLine}</p>}
      </div>
    )
  }
  if (selectedFace === "start" || selected.kind === "investment") {
    return (
      <div className="stack">
        <RenameField studyId={study.id} nodeId={selected.id} title={selected.title} locked={study.design.locked} />
        <SetupForm study={study} />
        <DesignPanel study={study} balance={balance} postAlreadyIn={postAlreadyIn} />
      </div>
    )
  }
  if (selected.kind === "use") {
    return (
      <div className="stack">
        <RenameField studyId={study.id} nodeId={selected.id} title={selected.title} locked={study.design.locked} />
        <p className="form-note">
          Cadence: {selected.cadence ?? "weekly"}. Use threshold is set with the groups on Investment / Design until Use fields move fully onto this node.
        </p>
        <DesignPanel study={study} balance={balance} postAlreadyIn={postAlreadyIn} />
      </div>
    )
  }
  if (selectedFace === "people" || selected.kind === "people" || selected.kind === "condition" || selected.kind === "experience") {
    return (
      <div className="stack">
        {selected.kind === "people" && (
          <RenameField studyId={study.id} nodeId={selected.id} title={selected.title} locked={study.design.locked} />
        )}
        <RolesPanel study={study} occupations={occupations} />
        <ConditionsPanel study={study} />
      </div>
    )
  }
  if (selectedFace === "metrics" || selected.kind === "outcome") {
    return (
      <div className="stack">
        {selected.kind === "outcome" && (
          <RenameField studyId={study.id} nodeId={selected.id} title={selected.title} locked={study.design.locked} />
        )}
        <OutcomesPanel study={study} templates={templates} />
        <BaselinePanel study={study} connections={connections} />
        <MeasurePanel study={study} connections={connections} />
      </div>
    )
  }
  return (
    <div className="stack">
      <ValuePanel study={study} nodeId={selected.id} />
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
  const modeParam = search.get("mode")
  const mode: CanvasMode = isCanvasMode(modeParam) ? modeParam : defaultMode(study)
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

  function selectFace(face: string) {
    const match = graph.nodes.find((node) => faceOf(node.kind) === face)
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
    setSelectedEdgeId(null)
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
    if (locked) return
    const kind = event.dataTransfer.getData("application/harrier-kind") as CanvasKind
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

  const detail = (
    <DetailBody
      study={study}
      selected={selected}
      selectedFace={selectedFace}
      selectedEdgeId={selectedEdgeId}
      occupations={occupations}
      templates={templates}
      connections={connections}
      balance={balance}
      postAlreadyIn={postAlreadyIn}
      report={report}
    />
  )

  return (
    <StudyWorkspace
      study={study}
      report={report}
      onSelectFace={selectFace}
      detail={detail}
      detailOpen={Boolean(selected || selectedEdgeId)}
    >
      <div className="studio-canvas-tools no-print">
        <div className="studio-palette">
          {CANVAS_PALETTE.map((item) => (
            <div
              key={item.kind}
              className="studio-palette-item"
              draggable={!locked}
              onDragStart={(event) => onDragStart(event, item.kind)}
              style={{ background: kindColor(item.kind) }}
              title={item.hint}
            >
              <strong>{item.label}</strong>
            </div>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={() => fitView({ padding: 0.22, maxZoom: 0.9, duration: 200 })}>
            Fit to screen
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending || locked} onClick={tidy}>
            Tidy up
          </button>
          <button type="button" className={outline ? "btn" : "btn btn-ghost"} onClick={() => setOutline((value) => !value)}>
            Outline
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || locked || !selected || selected.kind === "investment" || selected.kind === "verdict"}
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
}) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  )
}

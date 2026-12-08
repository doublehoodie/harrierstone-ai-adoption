"use client"

import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { connectChain, disconnectChain, lockAndGoLive } from "@/app/actions"
import { ConditionsPanel } from "@/components/client"
import { Status, useRunner } from "@/components/use-runner"
import { validateChain } from "@/lib/chain"
import type { Report } from "@/lib/analysis"
import type { Study } from "@/lib/types"

function kindColor(kind: string): string {
  if (kind === "investment") return "#e4eef8"
  if (kind === "people") return "#f8efe4"
  if (kind === "use") return "#e5f4ea"
  if (kind === "outcome") return "#f6f2e2"
  if (kind === "value") return "#ece4f8"
  if (kind === "comparison") return "#e6edf1"
  if (kind === "condition") return "#f8ecec"
  return "#f4f4f5"
}

function toNode(node: Study["graph"]["nodes"][number]): Node {
  return {
    id: node.id,
    position: { x: node.x ?? 0, y: node.y ?? 0 },
    data: {
      label: (
        <div className="stack" style={{ gap: "0.2rem" }}>
          <strong>{node.title}</strong>
          <span className="text-xs text-muted">{node.kind}</span>
        </div>
      ),
    },
    draggable: false,
    connectable: true,
    style: {
      border: "1px solid #d8d8db",
      borderRadius: 10,
      background: kindColor(node.kind),
      width: 210,
      fontSize: 13,
      padding: 8,
    },
  }
}

function toEdge(edge: Study["graph"]["edges"][number]): Edge {
  return { id: edge.id, source: edge.from, target: edge.to, animated: edge.evidence === "missing", label: edge.evidence }
}

export function StudyCanvas({ study, report }: { study: Study; report: Report }) {
  const graph = study.graph
  const locked = Boolean(study.design.locked)
  const missing = validateChain(graph, study.privacyFloor)
  const { run, pending, error, warnings } = useRunner()
  const [nodes] = useNodesState(graph.nodes.map(toNode))
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges.map(toEdge))

  function onConnect(conn: Connection) {
    if (!conn.source || !conn.target || locked) return
    run(async () => {
      const result = await connectChain(study.id, conn.source!, conn.target!)
      if (result.ok) setEdges((current) => addEdge(conn, current))
      return result
    })
  }

  function removeEdge(edgeId: string) {
    if (locked) return
    run(async () => {
      const result = await disconnectChain(study.id, edgeId)
      if (result.ok) setEdges((current) => current.filter((item) => item.id !== edgeId))
      return result
    })
  }

  return (
    <div className="stack">
      <header className="row justify-between">
        <div>
          <h1 className="screen-title">Canvas</h1>
          <p className="screen-note">Build one linked chain for setup, lock, monitoring, and decision.</p>
        </div>
        <button className="btn" disabled={pending || locked || missing.length > 0} onClick={() => run(() => lockAndGoLive(study.id))}>
          {locked ? "Locked" : "Lock and go live"}
        </button>
      </header>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="card stack" style={{ minHeight: 560 }}>
          <div style={{ height: 520 }}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onConnect={onConnect}
              onEdgesChange={onEdgesChange}
              onEdgeDoubleClick={(_, edge) => removeEdge(edge.id)}
              fitView
              panOnScroll
              nodesDraggable={false}
              nodesConnectable={!locked}
              edgesReconnectable={!locked}
            >
              <MiniMap zoomable pannable />
              <Controls />
              <Background />
            </ReactFlow>
          </div>
          <p className="form-note">Double-click a link to remove it. The canvas is read-only after lock.</p>
        </section>

        <section className="stack">
          <article className="card stack">
            <h2 className="font-semibold">What&apos;s missing</h2>
            {missing.length === 0 ? (
              <p className="text-sm">The chain is complete and can be locked.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </article>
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
          <ConditionsPanel study={study} />
          <article className="card stack">
            <h2 className="font-semibold">Outline view</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {graph.nodes.map((node) => (
                <li key={node.id}>
                  {node.kind}: {node.title}
                </li>
              ))}
            </ul>
          </article>
          <Status error={error} warnings={warnings} />
        </section>
      </div>
    </div>
  )
}

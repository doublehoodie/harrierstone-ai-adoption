"use client"

import { CHAIN_TEMPLATES, type ChainTemplate } from "@/lib/chain-templates"
import { KIND_TONE, layerLabel } from "@/lib/chain"
import type { ChainNodeKind } from "@/lib/types"

const CHIP: Record<string, string> = {
  investment: "Start",
  people: "People",
  use: "Use",
  condition: "Conditions",
  experience: "Experience",
  outcome: "Outcomes",
  value: "Value",
  verdict: "Verdict",
}

export function TemplatePicker({
  saved,
  selectedId,
  onSelect,
}: {
  saved: { id: string; name: string; blurb: string; kinds: ChainNodeKind[] }[]
  selectedId: string
  onSelect: (id: string) => void
}) {
  return (
    <div className="stack">
      <p className="kicker">Start from a chain</p>
      <div className="template-grid">
        {CHAIN_TEMPLATES.map((template) => (
          <TemplateCard key={template.id} template={template} selected={selectedId === template.id} onSelect={onSelect} />
        ))}
      </div>
      {saved.length > 0 && (
        <>
          <p className="kicker">Your templates</p>
          <div className="template-grid">
            {saved.map((template) => (
              <button
                key={template.id}
                type="button"
                className={selectedId === template.id ? "template-card on" : "template-card"}
                onClick={() => onSelect(template.id)}
                aria-pressed={selectedId === template.id}
              >
                <strong>{template.name}</strong>
                <span className="text-sm">{template.blurb}</span>
                <MiniChain kinds={template.kinds} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function TemplateCard({ template, selected, onSelect }: { template: ChainTemplate; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button type="button" className={selected ? "template-card on" : "template-card"} onClick={() => onSelect(template.id)} aria-pressed={selected}>
      <strong>{template.name}</strong>
      <span className="text-sm">{template.blurb}</span>
      <MiniChain kinds={template.preview} />
    </button>
  )
}

function MiniChain({ kinds }: { kinds: string[] }) {
  return (
    <span className="template-mini" aria-hidden="true">
      {kinds.map((kind) => (
        <span key={kind} style={{ background: KIND_TONE[kind as ChainNodeKind]?.fill ?? "#fff", color: KIND_TONE[kind as ChainNodeKind]?.mark ?? "#111" }}>
          {CHIP[kind] ?? layerLabel(kind as ChainNodeKind)}
        </span>
      ))}
    </span>
  )
}

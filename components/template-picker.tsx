"use client"

import { useMemo, useState } from "react"
import { CHAIN_TEMPLATES, MOST_USED_TEMPLATES, TEMPLATE_CATEGORIES, type ChainTemplate, type TemplateCategoryId } from "@/lib/chain-templates"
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
  const [category, setCategory] = useState<TemplateCategoryId | "saved">("assistants")
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const mostUsed = useMemo(
    () => MOST_USED_TEMPLATES.map((id) => CHAIN_TEMPLATES.find((item) => item.id === id)).filter((item): item is ChainTemplate => Boolean(item)),
    [],
  )
  const cards = needle
    ? CHAIN_TEMPLATES.filter((item) => `${item.name} ${item.blurb}`.toLowerCase().includes(needle))
    : category === "saved"
      ? []
      : CHAIN_TEMPLATES.filter((item) => item.category === category)
  const savedMatches = needle ? saved.filter((item) => `${item.name} ${item.blurb}`.toLowerCase().includes(needle)) : category === "saved" ? saved : []
  const showMost = !needle && category !== "saved"

  return (
    <div className="template-gallery">
      <div className="template-nav">
        <label className="field">
          <span className="sr-only">Search templates</span>
          <input className="input" value={query} placeholder="Search" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="template-cats" role="tablist" aria-label="Template categories">
          {TEMPLATE_CATEGORIES.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={category === item.id && !needle} className={category === item.id && !needle ? "on" : undefined} onClick={() => { setCategory(item.id); setQuery("") }}>
              {item.label}
            </button>
          ))}
          {saved.length > 0 && (
            <button type="button" role="tab" aria-selected={category === "saved" && !needle} className={category === "saved" && !needle ? "on" : undefined} onClick={() => { setCategory("saved"); setQuery("") }}>
              Your templates
            </button>
          )}
        </div>
      </div>
      <div className="stack">
        {showMost && (
          <section className="stack">
            <p className="kicker">Most used</p>
            <div className="template-grid">
              {mostUsed.map((template) => (
                <TemplateCard key={template.id} template={template} selected={selectedId === template.id} onSelect={onSelect} />
              ))}
            </div>
          </section>
        )}
        <div className="template-grid">
          {cards.map((template) => (
            <TemplateCard key={template.id} template={template} selected={selectedId === template.id} onSelect={onSelect} />
          ))}
          {savedMatches.map((template) => (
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
        {cards.length === 0 && savedMatches.length === 0 && <p className="text-sm text-muted">No templates match.</p>}
      </div>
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

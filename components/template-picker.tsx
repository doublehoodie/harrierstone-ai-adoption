"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { addTemplateCategory, renameTemplate, startTemplateDraft } from "@/app/actions"
import { CHAIN_TEMPLATES, MOST_USED_TEMPLATES, TEMPLATE_CATEGORIES, chainTemplate, type ChainTemplate } from "@/lib/chain-templates"
import { KIND_TONE, layerLabel } from "@/lib/chain"
import type { ChainNodeKind } from "@/lib/types"
import type { CustomTemplate } from "@/lib/workspace"

const CHIP: Record<string, string> = {
  investment: "Start",
  people: "People",
  use: "Use",
  condition: "Conditions",
  experience: "Experience",
  outcome: "Outcomes",
  value: "Value",
  verdict: "Decision",
}

export function TemplatePicker({
  saved,
  custom,
  categories,
  labels,
  selectedId,
  onSelect,
}: {
  saved: { id: string; name: string; blurb: string; kinds: ChainNodeKind[]; category?: string }[]
  custom: CustomTemplate[]
  categories: { id: string; label: string }[]
  labels: Record<string, string>
  selectedId: string
  onSelect: (id: string) => void
}) {
  const router = useRouter()
  const [category, setCategory] = useState("most-used")
  const [query, setQuery] = useState("")
  const [adding, setAdding] = useState(false)
  const [categoryName, setCategoryName] = useState("")
  const [error, setError] = useState("")
  const [opening, setOpening] = useState(false)
  const needle = query.trim().toLowerCase()
  const tabs = useMemo(
    () => [{ id: "most-used", label: "Most used" }, ...TEMPLATE_CATEGORIES, ...categories, { id: "saved", label: "Your templates" }],
    [categories],
  )
  const galleryTemplates = useMemo(() => CHAIN_TEMPLATES.filter((item) => item.id !== "blank"), [])
  const mostUsed = useMemo(
    () => MOST_USED_TEMPLATES.map((id) => galleryTemplates.find((item) => item.id === id)).filter((item): item is ChainTemplate => Boolean(item)),
    [galleryTemplates],
  )
  useEffect(() => {
    if (!tabs.some((item) => item.id === category)) setCategory("most-used")
  }, [tabs, category])
  const builtinCards = needle
    ? galleryTemplates.filter((item) => `${labels[item.id] ?? item.name} ${item.blurb}`.toLowerCase().includes(needle))
    : category === "most-used"
      ? mostUsed
      : category === "saved"
        ? []
        : galleryTemplates.filter((item) => item.category === category)
  const customCards = (needle ? custom.filter((item) => `${item.name} ${item.blurb}`.toLowerCase().includes(needle)) : custom.filter((item) => item.category === category))
  const savedMatches = needle
    ? saved.filter((item) => `${item.name} ${item.blurb}`.toLowerCase().includes(needle))
    : category === "saved"
      ? saved
      : saved.filter((item) => item.category === category)

  async function addCategory() {
    const result = await addTemplateCategory(categoryName)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setCategoryName("")
    setAdding(false)
    setError("")
    if (result.id) setCategory(result.id)
    router.refresh()
  }

  async function openCanvas() {
    setOpening(true)
    const result = await startTemplateDraft(category)
    if (!result.ok || !result.studyId) {
      setOpening(false)
      setError(result.ok ? "The canvas did not open." : result.error)
      return
    }
    router.push(`/studies/${result.studyId}/canvas?mode=build`)
  }

  async function rename(id: string, name: string) {
    const result = await renameTemplate(id, name)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError("")
    router.refresh()
  }

  return (
    <div className="template-gallery">
      <div className="template-nav">
        <label className="field">
          <span className="sr-only">Search templates</span>
          <input className="input" value={query} placeholder="Search" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="template-cats" role="tablist" aria-label="Template categories">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={category === item.id && !needle}
              className={category === item.id && !needle ? "on" : undefined}
              onClick={() => {
                setCategory(item.id)
                setQuery("")
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {adding ? (
          <div className="stack">
            <input
              className="input"
              value={categoryName}
              placeholder="Category name"
              onChange={(event) => setCategoryName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  void addCategory()
                }
              }}
            />
            <button type="button" className="btn" onClick={() => void addCategory()}>
              Add category
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setAdding(true)}>
            Add category
          </button>
        )}
      </div>
      <div className="stack">
        <div className="template-grid">
          {builtinCards.map((template) => (
            <TemplateCard
              key={template.id}
              id={template.id}
              name={labels[template.id] ?? template.name}
              blurb={template.blurb}
              kinds={template.preview}
              selected={selectedId === template.id}
              onSelect={onSelect}
              onRename={rename}
            />
          ))}
          {customCards.map((template) => {
            const base = chainTemplate(template.baseId)
            return (
              <TemplateCard
                key={template.id}
                id={template.id}
                name={template.name}
                blurb={template.blurb || base?.blurb || ""}
                kinds={base?.preview ?? []}
                selected={selectedId === template.id}
                onSelect={onSelect}
                onRename={rename}
              />
            )
          })}
          {savedMatches.map((template) => (
            <TemplateCard
              key={template.id}
              id={template.id}
              name={template.name}
              blurb={template.blurb}
              kinds={template.kinds}
              selected={selectedId === template.id}
              onSelect={onSelect}
              onRename={rename}
            />
          ))}
          {!needle && (
            <button type="button" className="template-card template-card-new" disabled={opening} onClick={() => void openCanvas()}>
              <strong>{opening ? "Opening…" : "New template"}</strong>
              <span className="text-sm">Opens the canvas. Save it after the chain is designed.</span>
            </button>
          )}
        </div>
        {builtinCards.length === 0 && customCards.length === 0 && savedMatches.length === 0 && needle && <p className="text-sm text-muted">No templates match.</p>}
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  )
}

function TemplateCard({
  id,
  name,
  blurb,
  kinds,
  selected,
  onSelect,
  onRename,
}: {
  id: string
  name: string
  blurb: string
  kinds: string[]
  selected: boolean
  onSelect: (id: string) => void
  onRename: (id: string, name: string) => void
}) {
  const [value, setValue] = useState(name)
  useEffect(() => setValue(name), [name])
  return (
    <div className={selected ? "template-card on" : "template-card"}>
      <input
        className="template-rename"
        aria-label={`Rename ${name}`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          const next = value.trim()
          if (next.length >= 2 && next !== name) onRename(id, next)
          else setValue(name)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            ;(event.target as HTMLInputElement).blur()
          }
        }}
      />
      <button type="button" className="template-card-pick" aria-pressed={selected} onClick={() => onSelect(id)}>
        <span className="text-sm">{blurb}</span>
        {kinds.length > 0 && <MiniChain kinds={kinds} />}
      </button>
    </div>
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

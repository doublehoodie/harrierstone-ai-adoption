import type { LiveAdapter } from "./adapter"
import { openaiAdapter } from "./openai"

/** Connectors that really sync. Anything else in the catalog is shown only in the Sample company. */
const LIVE: Record<string, LiveAdapter> = {
  [openaiAdapter.id]: openaiAdapter as LiveAdapter,
}

export function liveAdapter(id: string): LiveAdapter | null {
  return LIVE[id] ?? null
}

export function liveAdapterIds(): string[] {
  return Object.keys(LIVE)
}

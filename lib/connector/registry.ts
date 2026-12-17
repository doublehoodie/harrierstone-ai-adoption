import type { LiveAdapter } from "./adapter"
import { anthropicAdapter } from "./anthropic"
import { claudeEnterpriseAdapter } from "./claude-enterprise"
import { githubCopilotAdapter } from "./github-copilot"
import { openaiAdapter } from "./openai"

/** Connectors that really sync. Anything else in the catalog is shown only in the Sample company. */
const LIVE: Record<string, LiveAdapter> = {
  [openaiAdapter.id]: openaiAdapter as LiveAdapter,
  [anthropicAdapter.id]: anthropicAdapter as LiveAdapter,
  [claudeEnterpriseAdapter.id]: claudeEnterpriseAdapter as LiveAdapter,
  [githubCopilotAdapter.id]: githubCopilotAdapter as LiveAdapter,
}

export function liveAdapter(id: string): LiveAdapter | null {
  return LIVE[id] ?? null
}

export function liveAdapterIds(): string[] {
  return Object.keys(LIVE)
}

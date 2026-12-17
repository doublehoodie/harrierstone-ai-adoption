export type SourceCategory = "usage" | "outcomes" | "spend" | "existing" | "org" | "mcp"

/** How a company connects this source. The dialog shows only this method's fields. */
export type ConnectMethod = "sign-in" | "admin-key" | "app-install" | "contract" | "warehouse" | "file"

export interface SourceAdapter {
  id: string
  name: string
  category: SourceCategory
  /** Live pulls stay unwired until a company can sign in. CSV is the working path. */
  mode: "csv" | "unconfigured"
  note: string
  /** Label on the Connect button. Absent for a plain CSV. */
  button?: string
  /** The read-only access the button will ask for. */
  access?: string
  /** The only row this source is allowed to write. */
  writes?: string
  method: ConnectMethod
  /** Sign-in button reads "Sign in with {provider}". */
  provider?: string
  /** Admin role the sign-in note names. */
  adminRole?: string
  /** Where an admin key is copied from. */
  keyHint?: string
}

const SOURCE_LIST: Omit<SourceAdapter, "method" | "provider" | "adminRole" | "keyHint">[] = [
  { id: "csv-org", name: "Org CSV", category: "org", mode: "csv", note: "Title, team, and headcount. Names and emails are discarded." },
  { id: "csv-usage", name: "Usage CSV", category: "usage", mode: "csv", note: "Who (team), how often, how broadly, and seat or token cost." },
  {
    id: "chatgpt",
    name: "ChatGPT Enterprise",
    category: "usage",
    mode: "unconfigured",
    note: "Workspace admin, read-only usage.",
    button: "Connect ChatGPT",
    access: "A workspace admin key with read-only access to usage.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "claude",
    name: "Claude",
    category: "usage",
    mode: "unconfigured",
    note: "Primary Owner, read-only analytics.",
    button: "Connect Claude",
    access: "An Analytics key from the Primary Owner, read-only.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "copilot-m365",
    name: "Microsoft Copilot",
    category: "usage",
    mode: "unconfigured",
    note: "Admin center, read-only usage.",
    button: "Connect Microsoft 365",
    access: "A Microsoft 365 admin with read-only access to the Copilot usage report.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "gemini",
    name: "Gemini for Workspace",
    category: "usage",
    mode: "unconfigured",
    note: "Workspace admin, read-only usage.",
    button: "Connect Google",
    access: "A Workspace admin with read-only access to Gemini usage.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    category: "usage",
    mode: "unconfigured",
    note: "Org owner installs the HarrierStone GitHub App, read-only.",
    button: "Connect GitHub",
    access: "An organization owner installs the HarrierStone GitHub App with read-only access to Copilot metrics and teams.",
    writes: "Team-week usage: active people.",
  },
  {
    id: "cursor",
    name: "Cursor",
    category: "usage",
    mode: "unconfigured",
    note: "Team admin, read-only usage.",
    button: "Connect Cursor",
    access: "A team admin with read-only access to Cursor usage.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    category: "usage",
    mode: "unconfigured",
    note: "Org admin, read-only usage.",
    button: "Connect Claude Code",
    access: "An organization admin with read-only access to Claude Code usage.",
    writes: "Team-week usage: active people, sessions, breadth, seat cost, and token cost.",
  },
  {
    id: "workday-learning",
    name: "Workday Learning",
    category: "usage",
    mode: "unconfigured",
    note: "Share of people who completed the training.",
    button: "Connect Workday Learning",
    access: "Read-only access to course completion.",
    writes: "Team-week usage: share who completed the training.",
  },
  {
    id: "cornerstone",
    name: "Cornerstone",
    category: "usage",
    mode: "unconfigured",
    note: "Share of people who completed the training.",
    button: "Connect Cornerstone",
    access: "Read-only access to course completion.",
    writes: "Team-week usage: share who completed the training.",
  },
  {
    id: "docebo",
    name: "Docebo",
    category: "usage",
    mode: "unconfigured",
    note: "Share of people who completed the training.",
    button: "Connect Docebo",
    access: "Read-only access to course completion.",
    writes: "Team-week usage: share who completed the training.",
  },
  { id: "csv-outcomes", name: "Outcome CSV", category: "outcomes", mode: "csv", note: "Period, team, metric, value, and n." },
  {
    id: "hris",
    name: "HRIS",
    category: "outcomes",
    mode: "unconfigured",
    note: "Headcount, retention, and case time.",
    button: "Connect HR system",
    access: "Read-only access to headcount, retention, and case cycle time.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "ats",
    name: "ATS",
    category: "outcomes",
    mode: "unconfigured",
    note: "Time to fill and requisitions.",
    button: "Connect ATS",
    access: "Read-only access to time to fill and requisitions.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "tickets",
    name: "Ticketing",
    category: "outcomes",
    mode: "unconfigured",
    note: "Resolution, CSAT, and reopen rate.",
    button: "Connect tickets",
    access: "Read-only access to resolution time, CSAT, and reopen rate.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "crm",
    name: "CRM",
    category: "outcomes",
    mode: "unconfigured",
    note: "Win rate, cycle, and pipeline.",
    button: "Connect CRM",
    access: "Read-only access to win rate, cycle length, and pipeline.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "github",
    name: "GitHub or GitLab",
    category: "outcomes",
    mode: "unconfigured",
    note: "Cycle time, throughput, and review wait.",
    button: "Connect the repo host",
    access: "Read-only access to cycle time, throughput, and review wait.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "jira",
    name: "Jira",
    category: "outcomes",
    mode: "unconfigured",
    note: "Throughput and cycle time.",
    button: "Connect Jira",
    access: "Read-only access to throughput and cycle time.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "zendesk",
    name: "Zendesk",
    category: "outcomes",
    mode: "unconfigured",
    note: "Resolution, satisfaction, and reopen rate.",
    button: "Connect Zendesk",
    access: "Read-only access to ticket resolution, satisfaction, and reopen rate.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "servicenow",
    name: "ServiceNow",
    category: "outcomes",
    mode: "unconfigured",
    note: "Tickets and HR or IT cases.",
    button: "Connect ServiceNow",
    access: "Read-only access to cases and tickets.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "salesforce-service",
    name: "Salesforce Service Cloud",
    category: "outcomes",
    mode: "unconfigured",
    note: "Support cases.",
    button: "Connect Salesforce Service Cloud",
    access: "Read-only access to service cases.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "greenhouse",
    name: "Greenhouse",
    category: "outcomes",
    mode: "unconfigured",
    note: "Time to fill.",
    button: "Connect Greenhouse",
    access: "Read-only access to requisitions and time to fill.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "workday-recruiting",
    name: "Workday Recruiting",
    category: "outcomes",
    mode: "unconfigured",
    note: "Time to fill.",
    button: "Connect Workday Recruiting",
    access: "Read-only access to requisitions and time to fill.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "salesforce",
    name: "Salesforce",
    category: "outcomes",
    mode: "unconfigured",
    note: "Win rate, cycle, and pipeline.",
    button: "Connect Salesforce",
    access: "Read-only access to opportunities.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "hubspot",
    name: "HubSpot",
    category: "outcomes",
    mode: "unconfigured",
    note: "CRM or marketing campaigns.",
    button: "Connect HubSpot",
    access: "Read-only access to deals or campaigns.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "netsuite",
    name: "NetSuite",
    category: "outcomes",
    mode: "unconfigured",
    note: "Close and invoices.",
    button: "Connect NetSuite",
    access: "Read-only access to the close and invoices.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "sap",
    name: "SAP",
    category: "outcomes",
    mode: "unconfigured",
    note: "Close and invoices.",
    button: "Connect SAP",
    access: "Read-only access to the close and invoices.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "blackline",
    name: "BlackLine",
    category: "outcomes",
    mode: "unconfigured",
    note: "The financial close.",
    button: "Connect BlackLine",
    access: "Read-only access to close tasks.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "marketo",
    name: "Marketo",
    category: "outcomes",
    mode: "unconfigured",
    note: "Campaigns and assets.",
    button: "Connect Marketo",
    access: "Read-only access to campaigns.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "asana",
    name: "Asana",
    category: "outcomes",
    mode: "unconfigured",
    note: "Campaign or project cycle time.",
    button: "Connect Asana",
    access: "Read-only access to projects and tasks.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "jira-service",
    name: "Jira Service Management",
    category: "outcomes",
    mode: "unconfigured",
    note: "IT tickets.",
    button: "Connect Jira Service Management",
    access: "Read-only access to service tickets.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "ironclad",
    name: "Ironclad",
    category: "outcomes",
    mode: "unconfigured",
    note: "Contract review.",
    button: "Connect Ironclad",
    access: "Read-only access to contract workflows.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "docusign-clm",
    name: "DocuSign CLM",
    category: "outcomes",
    mode: "unconfigured",
    note: "Contract review.",
    button: "Connect DocuSign CLM",
    access: "Read-only access to contract workflows.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "coupa",
    name: "Coupa",
    category: "outcomes",
    mode: "unconfigured",
    note: "Purchase requests.",
    button: "Connect Coupa",
    access: "Read-only access to purchase requests.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "sap-ariba",
    name: "SAP Ariba",
    category: "outcomes",
    mode: "unconfigured",
    note: "Purchase requests.",
    button: "Connect SAP Ariba",
    access: "Read-only access to purchase requests.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  { id: "csv-spend", name: "Spend CSV", category: "spend", mode: "csv", note: "Seat cost, token cost, or a category column." },
  {
    id: "openai-api",
    name: "OpenAI API",
    category: "spend",
    mode: "unconfigured",
    note: "Token cost from the API.",
    button: "Connect OpenAI",
    access: "A read-only admin key for usage and cost.",
    writes: "Spend on the same week: token cost.",
  },
  {
    id: "anthropic-api",
    name: "Anthropic API",
    category: "spend",
    mode: "unconfigured",
    note: "Token cost and active people from the API.",
    button: "Connect Anthropic",
    access: "A read-only Admin API key for usage and cost.",
    writes: "Spend and usage on the same week: token cost and active people.",
  },
  {
    id: "cursor-seats",
    name: "Cursor seats",
    category: "spend",
    mode: "unconfigured",
    note: "Seat license for Cursor.",
    button: "Connect Cursor seats",
    access: "The seat contract: price, seats, and renewal.",
    writes: "License cost for the year.",
  },
  {
    id: "github-copilot-seats",
    name: "GitHub Copilot seats",
    category: "spend",
    mode: "unconfigured",
    note: "Seat license for GitHub Copilot.",
    button: "Connect GitHub Copilot seats",
    access: "The seat contract: price, seats, and renewal.",
    writes: "License cost for the year.",
  },
  {
    id: "zylo",
    name: "Zylo",
    category: "spend",
    mode: "unconfigured",
    note: "Software spend already tracked.",
    button: "Connect Zylo",
    access: "Read-only access to software spend.",
    writes: "License cost for the year.",
  },
  {
    id: "productiv",
    name: "Productiv",
    category: "spend",
    mode: "unconfigured",
    note: "Software spend already tracked.",
    button: "Connect Productiv",
    access: "Read-only access to software spend.",
    writes: "License cost for the year.",
  },
  {
    id: "workday-financials",
    name: "Workday Financials",
    category: "spend",
    mode: "unconfigured",
    note: "Accounting record of the spend.",
    button: "Connect Workday Financials",
    access: "Read-only access to the software spend account.",
    writes: "License cost for the year.",
  },
  {
    id: "aws",
    name: "AWS",
    category: "spend",
    mode: "unconfigured",
    note: "Cloud bill.",
    button: "Connect AWS",
    access: "Read-only access to cost and usage.",
    writes: "Usage cost for the year.",
  },
  {
    id: "azure",
    name: "Azure",
    category: "spend",
    mode: "unconfigured",
    note: "Cloud bill.",
    button: "Connect Azure",
    access: "Read-only access to the Azure cost export.",
    writes: "Usage cost for the year.",
  },
  {
    id: "gcp-billing",
    name: "Google Cloud billing export",
    category: "spend",
    mode: "unconfigured",
    note: "Cloud bill.",
    button: "Connect Google Cloud",
    access: "Read-only access to the billing export.",
    writes: "Usage cost for the year.",
  },
  {
    id: "snowflake",
    name: "Snowflake",
    category: "spend",
    mode: "unconfigured",
    note: "A table that already holds the cost.",
    button: "Connect Snowflake",
    access: "A read-only role on the cost table.",
    writes: "The cost rows in that table.",
  },
  {
    id: "bigquery",
    name: "BigQuery",
    category: "spend",
    mode: "unconfigured",
    note: "A table that already holds the cost.",
    button: "Connect BigQuery",
    access: "A read-only role on the cost table.",
    writes: "The cost rows in that table.",
  },
  {
    id: "databricks",
    name: "Databricks",
    category: "spend",
    mode: "unconfigured",
    note: "A table that already holds the cost.",
    button: "Connect Databricks",
    access: "A read-only role on the cost table.",
    writes: "The cost rows in that table.",
  },
  {
    id: "billing",
    name: "Provider billing",
    category: "spend",
    mode: "unconfigured",
    note: "Invoices for seats and tokens.",
    button: "Connect billing",
    access: "Read-only access to invoices for seats and tokens.",
    writes: "Spend on the same week: seat, token, or other.",
  },
  {
    id: "cloudzero",
    name: "CloudZero",
    category: "spend",
    mode: "unconfigured",
    note: "Cost the client already pays to compute.",
    button: "Connect CloudZero",
    access: "Read-only access to the CloudZero cost export or API.",
    writes: "Spend on the same week.",
  },
  {
    id: "dx",
    name: "DX",
    category: "existing",
    mode: "unconfigured",
    note: "Engineering metrics the client already pays for.",
    button: "Connect DX",
    access: "Read-only access to a DX export or API. Recognized engineering columns land as outcomes.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "jellyfish",
    name: "Jellyfish",
    category: "existing",
    mode: "unconfigured",
    note: "Engineering metrics the client already pays for.",
    button: "Connect Jellyfish",
    access: "Read-only access to Jellyfish engineering metrics.",
    writes: "Team-week outcome: metric, value, and n.",
  },
  {
    id: "mcp",
    name: "MCP server",
    category: "mcp",
    mode: "unconfigured",
    note: "A server you already run. HarrierStone calls it.",
    button: "Connect MCP",
    access: "A server address and a read-only token. A tool that returns people is refused.",
    writes: "Whichever you choose: usage, outcomes, or spend, as a team-week row.",
  },
]

const SIGN_IN: Record<string, { provider: string; adminRole: string }> = {
  github: { provider: "GitHub", adminRole: "Organization owner" },
  salesforce: { provider: "Salesforce", adminRole: "Salesforce admin" },
  "salesforce-service": { provider: "Salesforce", adminRole: "Salesforce admin" },
  azure: { provider: "Microsoft", adminRole: "Billing administrator" },
  "gcp-billing": { provider: "Google", adminRole: "Billing account admin" },
}

const CONTRACT = new Set(["chatgpt", "copilot-m365", "gemini", "github-copilot-seats", "cursor-seats"])
/** Installed as the client's own app, such as the HarrierStone GitHub App. */
const APP_INSTALL: Record<string, { provider: string; adminRole: string }> = {
  "github-copilot": { provider: "GitHub", adminRole: "Organization owner" },
}
const WAREHOUSE = new Set(["snowflake", "bigquery", "databricks"])

const KEY_HINT: Record<string, string> = {
  "openai-api": "OpenAI platform, a read-only admin key.",
  "anthropic-api": "Anthropic console, a read-only admin key.",
  claude: "Anthropic console, a read-only admin key.",
  "claude-code": "Anthropic console, a read-only admin key.",
  cursor: "Cursor dashboard, a read-only admin API key.",
  aws: "AWS billing console, a read-only cost and usage key.",
  zylo: "Zylo admin, a read-only API key.",
  productiv: "Productiv admin, a read-only API key.",
  netsuite: "NetSuite, an integration role with read-only access.",
  sap: "SAP, an integration role with read-only access.",
  "workday-financials": "Workday, an integration role with read-only access.",
  billing: "Connect your read-only access to invoices for seats and tokens",
}

function attachMethod(source: Omit<SourceAdapter, "method" | "provider" | "adminRole" | "keyHint">): SourceAdapter {
  if (source.mode === "csv" || source.id.startsWith("csv-")) return { ...source, method: "file" }
  const sign = SIGN_IN[source.id]
  if (sign) return { ...source, method: "sign-in", provider: sign.provider, adminRole: sign.adminRole }
  const app = APP_INSTALL[source.id]
  if (app) return { ...source, method: "app-install", provider: app.provider, adminRole: app.adminRole }
  if (CONTRACT.has(source.id)) return { ...source, method: "contract" }
  if (WAREHOUSE.has(source.id)) return { ...source, method: "warehouse" }
  return { ...source, method: "admin-key", keyHint: KEY_HINT[source.id] ?? source.access ?? "The admin console for this system." }
}

export const SOURCES: SourceAdapter[] = SOURCE_LIST.map(attachMethod)

export function sourceAdapter(id: string): SourceAdapter | undefined {
  return SOURCES.find((source) => source.id === id)
}

export const SOURCE_GROUPS: { id: SourceCategory; label: string }[] = [
  { id: "usage", label: "Admin usage" },
  { id: "outcomes", label: "System of record" },
  { id: "spend", label: "Billing" },
  { id: "org", label: "People" },
  { id: "existing", label: "Tools already in use" },
  { id: "mcp", label: "Custom server" },
]

const TOOL_VENDOR: Record<string, string> = {
  chatgpt: "OpenAI",
  claude: "Anthropic",
  "copilot-m365": "Microsoft",
  gemini: "Google",
  "github-copilot": "GitHub",
  "github-copilot-seats": "GitHub",
  cursor: "Anysphere",
  "claude-code": "Anthropic",
  "workday-learning": "Workday",
  cornerstone: "Cornerstone",
  docebo: "Docebo",
}

/** Tool names a company can add, with the vendor filled in when we know it. */
export function toolSuggestions(): { name: string; vendor: string }[] {
  const seen = new Set<string>()
  const rows: { name: string; vendor: string }[] = []
  for (const source of SOURCES) {
    if (source.category !== "usage" || source.mode !== "unconfigured") continue
    if (seen.has(source.name)) continue
    seen.add(source.name)
    rows.push({ name: source.name, vendor: TOOL_VENDOR[source.id] ?? "" })
  }
  return rows
}

export function connectableSources(): SourceAdapter[] {
  return SOURCES.filter((source) => source.mode === "unconfigured" && source.button && source.access && source.writes)
}

export function sourcesBy(category: SourceCategory): SourceAdapter[] {
  return SOURCES.filter((source) => source.category === category)
}

/** Accounts that can fill one file on a study. The custom server stays in Settings. */
export function sourcesFor(slot: "usage" | "outcomes" | "spend"): SourceAdapter[] {
  const live = connectableSources().filter((source) => source.id !== "mcp")
  if (slot === "usage") return live.filter((source) => source.category === "usage")
  if (slot === "spend") return live.filter((source) => source.category === "spend")
  return live.filter((source) => source.category === "outcomes" || source.category === "existing")
}

export function uploadAnchor(category: SourceCategory): string {
  if (category === "usage") return "#upload-usage"
  if (category === "spend") return "#upload-spend"
  return "#upload-outcomes"
}

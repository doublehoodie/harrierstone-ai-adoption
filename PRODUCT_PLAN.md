# HarrierStone — Product Plan

> Guidance for building the product. This sets direction, principles and boundaries. It is **not** a spec: implementation choices (stack, data model, UI, libraries, sequencing) are left to whoever is building. When this document and a better idea conflict, take the better idea and update this file.

## 1. What we're building

HarrierStone measures whether an AI investment actually worked.

A company is about to roll out an AI tool, deploy an agent, run an AI training program, or renew AI seats. HarrierStone captures a **baseline before**, measures **outcomes during**, and ends with a **keep / expand / cut decision** backed by evidence. It does this through its own measurement model (section 2), which ties the people who use AI to their work outcomes and those outcomes to value.

**One-line test for any feature:** does it help a company make a better decision about an AI investment? If not, it probably doesn't belong.

## 2. The measurement model

HarrierStone has its own measurement model. Working name: **the HarrierStone model**. The final name will be chosen and cleared as a trademark, so keep the display name in one constant and use neutral names in code (`chain`, layers `use`, `outcome`, `value`, `condition`, `experience`).

The model measures what **each client defines** as productivity and value. Not every AI investment has a direct line to money (ChatGPT for an HR team has no obvious financial output), so the client names the work outcomes that matter and how, if at all, they convert to dollars. HarrierStone makes them state it before go-live and then holds the study to it.

### Three core layers, always linked

| Layer | The question it answers | What it holds | Example: ChatGPT for recruiters |
|---|---|---|---|
| **Use** | Who uses the AI, how much, and for which work? | People (teams, mapped roles) or agents; how often and how broadly they use it; the mapped tasks (from the ontology) the use is aimed at | Recruiting team; weekly active use; drafting job descriptions and screening notes |
| **Work outcomes** | Did the work of those same people change, compared with a comparison group? | The client's chosen metrics, locked before go-live, measured on the same teams as the Use layer | Time to fill (days); recruiter hours per hire |
| **Value** | What is that change worth, against what it cost? | The investment's cost, plus a conversion from outcome to dollars when a credible one exists | Recruiter hours x hourly wage; daily cost of a vacant role agreed with finance; otherwise dollars of AI spend per day of time to fill saved |

**Linking rules (the chain):**

1. **People -> Use -> Work outcome.** Every work outcome is linked to the people whose use is expected to move it, and is measured on those same teams. An outcome with no linked use is not part of the study.
2. **Work outcome -> Value.** Every work outcome reaches value in exactly one of three ways:
   - **Already in dollars** (for example, contractor or overtime spend).
   - **Converted:** outcome change x a rate. Every rate has a unit, a source, a date and a named owner who agreed to it (usually finance). Product defaults are labeled as defaults; clients can override them, and overrides are logged.
   - **Not converted:** the study reports cost per unit of outcome (cost-effectiveness) and lists the outcome as a non-dollar benefit. This is an honest end state, not a failure. Never invent a rate.
3. **Cost** attaches to the investment (seats, tokens, agent spend, training fees) and flows into Value.
4. **Every link carries** a one-line rationale ("why we expect this use to move this outcome"), the mapped tasks it runs through, and, at Decide, an evidence status: **measured** (against a comparison group), **assumed** (an agreed rate, not measured) or **missing**.
5. **The whole chain is pre-registered.** Nodes, links, the use threshold and conversion rates lock at go-live, not just the metrics. Amendments are logged and trigger the existing withhold rule.

Some roles link easily (support tickets have a clear cost); some do not (HR, strategy, legal). A study that stops honestly at cost per outcome is still a complete study.

### Secondary layers: explain, never decide

- **Conditions:** what makes use possible: manager support, time to learn, a clear AI policy, training offered, access. Captured in a setup checklist the study owner fills in. Attached to People or Use. No employee question.
- **Experience:** the pulse: quality, effectiveness, cognitive load and autonomy, plus one **usefulness** item ("How useful is [tool] for your work?") and one **confidence** item ("I'm confident using [tool] for my core tasks"). At most six items, fixed across waves. Experience items apply to people, never to agents.

Secondary layers never produce the verdict. They explain it.

### Reading the chain

Keep / expand / cut stays, and is still withheld under the existing rules. Every verdict now also names where the chain held or broke:

| Reason | What happened | What it usually means |
|---|---|---|
| **Use gap** | Use stayed below the pre-registered threshold | The rollout failed, not necessarily the tool. Look at Conditions. |
| **Outcome gap** | Use was real; the outcome did not move against the comparison group | The tool is not helping this work |
| **Value gap** | The outcome moved; its value does not cover the cost | A real effect with a poor return at this price |
| **Chain holds** | Use, outcome and value are all supported | Evidence for keep or expand |

Use is never the headline result (principle 1 still holds). It is what makes a null result readable.

### Agents

An agent is a worker on the Use layer. Its "use" is its runs and its completion and hand-off rates; it is measured on the same work outcomes as people; its spend is its cost.

### What we borrow, and what we add (internal note)

The model draws on long-standing training-evaluation practice, but it is our own. Rough crosswalk, for the white paper and HR sales materials only: Kirkpatrick Level 3 (behavior) is close to Use; Level 4 (results) to Work outcomes; Levels 1 and 2 (reaction, learning) to the usefulness and confidence items; "required drivers" to Conditions; "leading indicators" to weekly outcome reads. What we add: a comparison group (causal design), an explicit link from people to outcomes to dollars, and value as return on investment or cost-effectiveness. **Do not put "Kirkpatrick" or "Four Levels" in the product UI or code names** (registered marks of Kirkpatrick Partners).

## 3. Who it's for

- **Target companies:** ~200–5,000 employees, for-profit, already using AI tools (not just exploring), no large in-house analytics team.
- **Buyer (varies by company):** CHRO / VP People, Head of AI or Transformation, or COO — whoever owns the rollout.
- **Day-to-day user:** a people analytics lead, HR business partner or program manager who sets up and runs studies. Not a data scientist — the product must do the statistics for them.
- **Results audience:** the CFO and executive team.
- **Employees:** answer short pulse surveys. Never individually tracked or reported on.

## 4. The core flow

A study is built on **one continuous canvas**, not a series of pages. The user drags nodes onto the canvas and connects them, and the product checks the chain as they go. The study graph is the single source of truth: every other screen (team list, report, PDF) is a view of it.

**Node types:** Investment (what is rolled out, when, and its cost) · People (team, mapped role or agent) · Use · Work outcome · Value · Condition · Experience · Comparison (who goes first, who waits, staggered dates, power check).

**Allowed links:** Investment -> People · People -> Use -> Work outcome -> Value · Condition -> People or Use · Experience -> People · Comparison -> People. Anything else is refused with a plain-language reason.

The same seven steps happen on the canvas:

1. **Set up the study** — Investment node; a function template or Kestrel drafts a starter graph from a plain-language description.
2. **Map roles** — People nodes come from the role map (the ontology: O*NET and ESCO tasks); the user reviews matches.
3. **Choose outcomes and value** — Work outcome nodes from function templates or custom; each is connected to Use and to Value.
4. **Capture the baseline** — nodes show baseline status as data arrives; baseline pulse.
5. **Design the comparison** — Comparison node; warn when groups are too small; the power check shows on the node.
6. **Lock and measure** — a "what's missing" panel must be clear before **Lock and go live**: every outcome linked to use and to value (or marked not converted), every group at 5 or more, a comparison exists, every rate has a source and an owner, the use threshold is set. After lock, the canvas is read-only and shows data status on each node.
7. **Decide** — links show their evidence status and effect with a range; the verdict and its reason sit on the chain; the report opens with a one-page chain view.

Provide a keyboard-usable outline view of the same graph for accessibility.

## 5. Capabilities (MVP scope)

The MVP aims to cover all of these. Depth per area is the builder's call.

| Area | What it needs to do |
|---|---|
| **AI usage data** | Pull usage from major AI platforms (ChatGPT Enterprise, Microsoft Copilot, Gemini for Workspace, Claude), coding tools (GitHub Copilot, Cursor, Claude Code), and CSV upload. Normalize everything into a small common shape: *who* (joined to org/team), *how often*, *how broadly*. |
| **Outcome data** | Pull business outcomes from systems of record — HR/HRIS, recruiting (ATS), ticketing, CRM, engineering (GitHub/GitLab, Jira) — plus CSV upload. Organized as **function templates** (HR, customer support, sales, engineering, finance/ops, marketing). |
| **AI spend & agents** | Seat costs plus token/API spend (provider billing APIs or imports from cost tools). **Agents are treated as workers:** measured against the same outcome metrics as people, with their spend as their cost. |
| **Role mapping** | Map client roles to tasks automatically using the ontology (O*NET and ESCO task data); human review screen. Keep the mapping layer modular so the ontology can grow. |
| **Pulse surveys** | Up to six items (quality, effectiveness, cognitive load, autonomy, usefulness, confidence), fixed across waves; validated I/O measures where possible; baseline + follow-up waves; delivered via email or Slack/Teams. Secondary: they explain the verdict, never decide it. |
| **Study design** | Comparison groups or staggered rollout; sample-size/power check; the whole chain pre-registered (nodes, links, use threshold, conversion rates). |
| **Study canvas** | One drag-and-drop canvas to build, lock, monitor and read a study. Templates and Kestrel produce starter graphs. Outline view for keyboard users. |
| **Value conversion** | A rates library: unit, source, date and owner for every rate; defaults labeled; client overrides logged; cost-effectiveness when no credible rate exists. |
| **Analysis** | Before/after with comparison (e.g., difference-in-differences); adoption segments (behavioral clustering of usage); cost per outcome for **human / human + AI / agent-only** work. Show ranges and confidence, not just point estimates. Per-link evidence status (measured / assumed / missing) and a verdict reason (use gap, outcome gap, value gap, chain holds). |
| **Decision report** | Opens with a one-page chain view. One-page executive summary + drill-downs. Three lenses on the same data: people/adoption (CHRO), portfolio/spend (Head of AI), operations/throughput (COO). Export to PDF/slides. |
| **Existing tools** | If a client already uses DX, Jellyfish, CloudZero, etc., import their exports rather than duplicating them. |

**Out of scope:** shadow-AI detection or anything requiring software on employee devices.

## 6. Principles (non-negotiable)

1. **Outcomes over activity.** Usage is an input, never the headline result.
2. **Privacy by design.** Results only for groups above a minimum size (e.g., 5+). No individual-level reports. Read-only connections. Ship an employee-notice template.
3. **Every source is optional.** Each connector can be turned off; CSV upload always works as a fallback. A client waiting on IT access should still be able to start.
4. **Honest statistics.** Show uncertainty. Say "not enough data" when that's the truth. Never let the UI imply causation the design doesn't support.
5. **Integrate, don't rebuild.** Prefer importing from tools clients already have.
6. **Demo-able without a client.** Ship realistic synthetic data so the full flow can be shown end to end.
7. **Built for non-statisticians.** Plain language everywhere; methods explained on demand.
8. **The client defines value; we hold them to it.** Clients choose what counts as productivity and value. The whole chain is locked before go-live, and every dollar figure shows where its rate came from.

## 7. What good looks like

- Contract to captured baseline in **≤ 2 weeks**.
- **≥ 70%** of a client's roles map to O*NET tasks without manual edits.
- Pulse response rate **≥ 40%**.
- Every completed study ends in a decision the buyer says they acted on.
- Every completed study shows the full chain, or names the link that broke.
- Every dollar figure in a report traces to a rate with a source and an owner.
- A user can go from a template to a lockable chain in one sitting, without help.

## 8. Known risks to design around

- **Data access is slow** (client IT and security reviews) → CSV path and synthetic demo data from day one.
- **Small teams** make results noisy → power check up front; ranges in reports.
- **Employee trust** → group-level only; transparent notice.
- **Sensitive data types** (billing, code metadata, HR records) → minimize what's stored; keep sources separable; plan for SOC 2.
- **Vendor API changes** → isolate each connector so one breaking doesn't break the product.
- **Client-defined value drifts into vanity metrics** → lock the whole chain before go-live; every rate needs a source and an owner.
- **A canvas is harder than forms for non-technical users** → starter graphs from templates and Kestrel, inline validation, an outline view.
- **Some roles have no credible dollar link** → cost-effectiveness is a complete answer; never invent a rate.

## 9. Decisions made while building the MVP

- **Templates at full depth first:** HR, engineering, and customer support. Sales, finance/ops, and marketing ship with a core metric set and the shared pulse.
- **Grain of data:** team and wave. CSV uploads that contain names, emails, or employee ids drop those columns. Groups under 5 are hidden. The floor can be raised, not lowered.
- **Ontology:** O*NET-SOC titles and a short task list, behind one swappable module. AI-exposure tags are ours, not O*NET's. A match at 75% or better counts as automatic. A person still reviews the list.
- **Ontology (December 2026):** the product uses the occupational ontology from Paul Zhou's thesis, which links O*NET and ESCO task data, to map each job title to its tasks. Paul owns the intellectual property; HarrierStone uses it with his permission.
- **Connectors:** each source has to land in one common shape (team, period, how often, how broadly, spend, outcome). CSV is the working path, including a DX-style export. Live vendor APIs are not simulated. They stay unwired until a client grants read-only access.
- **Statistics:** difference-in-differences on weekly team results, with a 95% range and no p-value. Keep / expand / cut is withheld when there is no comparison group, the range cannot separate "nothing" from "a gain that would matter," the power check fails, the groups were already diverging, a group is under the floor, the pre-registration was amended, or the design was locked after measurement data was already loaded.
- **Agents:** measured on the same outcomes as a team. The agent's own cost leaves human pay out and is labeled as not comparable to a fully loaded person.
- **Pulses:** four original items (quality, effectiveness, cognitive load, autonomy), plus usefulness and confidence from December 2026; at most six, fixed across waves. They are not a published instrument, and they do not decide the study. Sending a wave is simulated in this preview.
- **Pricing:** still open. Spend, agents, and engineering stay in their own modules so they can be packaged separately later.
- **Beyond O*NET:** decided in December 2026: role mapping uses Paul's ontology (see Ontology (December 2026)). Only the mapping module needs to change.
- **Measurement model (December 2026):** HarrierStone's own three linked layers (Use -> Work outcomes -> Value) plus two secondary layers (Conditions, Experience). See section 2.
- **Setup experience (December 2026):** one canvas; the study graph is the source of truth; pages become views of it.
- **Verdict reasons (December 2026):** every keep / expand / cut names a use gap, outcome gap, value gap, or that the chain holds. A use gap is a reason on that verdict, not a separate verdict.
- **Use threshold (December 2026):** every new study starts at 50%. For people, that means at least half of the group that got the tool uses it in a typical week, averaged over the measurement weeks. For an agent, the agent handles at least half of the eligible work items. The label is "HarrierStone default" (a judgment call, not a research standard). The user can change it. It stays on the "what's missing" list until the user confirms it. Locking the chain locks the threshold.
- **Conditions (December 2026):** the six check-in items stay the experience items (quality, effectiveness, cognitive load, autonomy, usefulness, confidence). Conditions are a setup checklist only.
- **Ontology build (December 2026):** `OntologyThesis/` at the repo root is Paul Zhou's thesis ontology. He owns the intellectual property; HarrierStone uses it with his permission. The folder is gitignored. A build script reads the thesis files and writes one compact JSON into `data/ontology.json`, including the ontology git commit as its version. The role-mapping module reads that JSON. A title that matches an occupation in the JSON uses it; every other title uses the existing O*NET list. The role map shows the source as "Ontology" or "O*NET". Coverage grows by rerunning the script.
- **Chain reason (December 2026):** a keep, expand, or cut names one reason. A use gap comes first, when use is under the confirmed bar. An outcome gap is next, when use cleared the bar and the outcome did not move in the agreed direction. A value gap is when the outcome moved and an agreed rate, or a metric already in dollars, does not cover the cost. A value marked not converted is a finished reading (cost per outcome) and can hold the chain. No reason is named while the verdict is withheld, including after an amendment.
- **Report and check-ins (December 2026):** the decision report and PDF open with a one-page chain view. Experience check-ins are six fixed items (quality, effectiveness, cognitive load, autonomy, usefulness, confidence). Conditions are a study-owner checklist only. The public demo opens on a study canvas.
- **Canvas-first rollout (December 2026):** a new rollout opens on the canvas. Users drag nodes from a palette, connect them, and edit each node in a side panel. The seven step pages become node panels and leave the sidebar; the sidebar is Canvas, Checklist, Live, and Report. Node names users see are Start, People, Metrics, and Results. Start holds the study question, the tool and its cost, and the comparison design. Use and the use threshold are fields inside People, not a separate node. Code keeps the neutral layer names. Implemented: sidebar is those four; old step routes redirect into the matching canvas face or report.
- **Study questions (December 2026):** Start offers financial return, time to productivity, cost per outcome, and a work metric moved. Time to productivity is a new metric family (ramp time for new hires or new tool users). Implemented: `study.question`, `lib/starters.ts` (`applyStarter`, TTP metrics), new rollouts open on the canvas with a starter.
- **Baseline (December 2026):** History and Data merge into the Metrics node, which asks whether past weeks are on file. With none, HarrierStone captures the baseline forward and go-live waits. The default is 4 weeks; the user can change it. Fewer than 4 weeks is allowed down to 2 (the estimate needs two) and is flagged on the checklist and in the power check. Implemented: `design.baselineMode` (`past` | `forward`), `design.plannedBaselineWeeks`, go-live gates on `baselineReady`, and the Metrics panel hosts Outcomes + Baseline + Measure.
- **Checklist (December 2026):** one panel lists the recommended steps with check marks. Required items gate Lock and go live; recommended items (conditions, employee notice) show but do not block. Clicking an item selects the node that needs work. Implemented: `lib/checklist.ts`, `/checklist` route, canvas Checklist toggle, and `requiredChecklistGaps` on lock/go-live.
- **Consulting in the product (December 2026):** not in the product yet. HarrierStone's guidance happens outside it.

### Still open (December 2026)

- The final name of the model and of the product, and a trademark clearance search.
- Who owns the measurement model: kept flexible, to be decided with the co-founder.
- Whether the training-evaluation crosswalk appears in the client report or only in sales materials (decide after discovery interviews).
- Task-level use (which tasks AI is used for, reported for groups only) once connectors can provide it.

# HarrierStone — Product Plan

> Guidance for building the product. This sets direction, principles and boundaries. It is **not** a spec: implementation choices (stack, data model, UI, libraries, sequencing) are left to whoever is building. When this document and a better idea conflict, take the better idea and update this file.

## 1. What we're building

HarrierStone measures whether an AI investment actually worked.

A company is about to roll out an AI tool, deploy an agent, run an AI training program, or renew AI seats. HarrierStone captures a **baseline before**, measures **outcomes during**, and ends with a **reading against the owner's bar** plus a **decision the owner records** (Keep, Expand, Cut, Change the rollout, or Extend). It does this through its own measurement model (section 2), which ties the people who use AI to their work outcomes and those outcomes to value.

**One-line test for any feature:** does it help a company make a better decision about an AI investment? If not, it probably doesn't belong.

## 2. The measurement model

HarrierStone has its own measurement model. Working name: **the Quarry model**. The final name will be chosen and cleared as a trademark, so keep the display name in one constant and use neutral names in code (`chain`, layers `use`, `outcome`, `value`, `condition`, `experience`).

The model measures what **each client defines** as productivity and value. Not every AI investment has a direct line to money (ChatGPT for an HR team has no obvious financial output), so the client names the work outcomes that matter and how, if at all, they convert to dollars. HarrierStone makes them state it before go-live and then holds the study to it.

### Three core layers, always linked

| Layer | The question it answers | What it holds | Example: ChatGPT for recruiters |
|---|---|---|---|
| **Use** | Who uses the AI, how much, and for which work? | People (teams, mapped roles) or agents; how often and how broadly they use it; the mapped tasks (from the ontology) the use is aimed at | Recruiting team; weekly active use; drafting job descriptions and screening notes |
| **Work outcomes** | Did the work of those same people change, compared with a comparison group? | The client's chosen metrics, locked before go-live, measured on the same teams as the Use layer | Time to fill (days); recruiter hours per hire |
| **Value** | What is that change worth, against what it cost? | The investment's cost, plus a conversion from outcome to dollars when a credible one exists | Recruiter hours x hourly wage; daily cost of a vacant role agreed with finance; otherwise dollars of AI spend per day of time to fill saved |

**Linking rules (the chain):**

1. **People -> Use -> Work outcome.** Every work outcome is linked to the people whose use is expected to move it, and is measured on those same teams. An outcome with no linked use is not part of the study.
2. **Work outcome -> Value.** Every work outcome has its own Value, reached in exactly one of three ways:
   - **Already in dollars** (for example, contractor or overtime spend).
   - **Converted:** outcome change x a rate. Every rate has a unit, a source, a date and a named owner who agreed to it (usually finance). Product defaults are labeled as defaults; clients can override them, and overrides are logged.
   - **Not converted:** the study reports cost per unit of outcome (cost-effectiveness) and lists the outcome as a non-dollar benefit. This is an honest end state, not a failure. Never invent a rate.
   - **No double counting.** Values are not added together by default. The verdict's value check uses the primary outcome; other outcomes' values show beside it and join a total only when the study owner marks them as not overlapping (time to fill and recruiter hours per hire, for example, overlap).
3. **Cost** attaches to the investment (seats, tokens, agent spend, training fees) and flows into Value.
4. **Every link carries** a one-line rationale ("why we expect this use to move this outcome"), the mapped tasks it runs through, and, at Decide, an evidence status: **measured** (against a comparison group), **assumed** (an agreed rate, not measured) or **missing**.
5. **The whole chain is pre-registered.** Nodes, links, the use threshold and conversion rates lock at go-live, not just the metrics. Amendments are logged and trigger the existing withhold rule.

Some roles link easily (support tickets have a clear cost); some do not (HR, strategy, legal). A study that stops honestly at cost per outcome is still a complete study.

### Secondary layers: explain, never decide

- **Conditions:** what makes use possible: manager support, time to learn, a clear AI policy, training offered, access. Captured in a setup checklist the study owner fills in. Attached to People or Use. No employee question.
- **Experience:** the pulse: quality, effectiveness, cognitive load and autonomy, plus one **usefulness** item ("How useful is [tool] for your work?") and one **confidence** item ("I'm confident using [tool] for my core tasks"). At most six items, fixed across waves. Experience items apply to people, never to agents.

Secondary layers never produce the reading. They explain it.

### Reading and decision

The product does not auto-decide Keep / Expand / Cut. It reports a **reading** against the **bar** the owner confirmed before go-live (the smallest change in the main outcome worth paying for). An optional **goal** can show progress only; it never changes the reading.

| Reading | What it means |
|---|---|
| **Cleared the bar** | The whole 95% range is past the bar |
| **Below the bar** | The whole range falls short of the bar |
| **Can't tell yet** | The range straddles the bar, or the study is not ready to judge |
| **Not fairly tested** | Use stayed below the use target |

Every reading that can name a break also names where the chain held or broke:

| Reason | What happened | What it usually means |
|---|---|---|
| **Use gap** | Use stayed below the use target | The rollout failed, not necessarily the tool. Look at Conditions. |
| **Outcome gap** | Use was real; the outcome did not clear the bar | The tool is not helping this work |
| **Value gap** | The outcome cleared the bar; its value does not cover the cost | A real effect with a poor return at this price |
| **Chain holds** | Use, outcome and value are all supported | Evidence the owner can act on |

Use is never the headline result (principle 1 still holds). It is what makes a null result readable.

The **Decision** node (graph kind `verdict`) sits at the end of the chain. The study owner records Keep, Expand, Cut, Change the rollout, or Extend the study, with a one-sentence reason. Until then the report shows "No decision yet". Recorded decisions are listed with who decided and when.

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

HarrierStone is **one canvas**. A study is a diagram of the Quarry model, built, watched and read in the same place. The study graph is the single source of truth: the report, the PDF and every list are views of it.

**Three modes:**

- **Design** — build and edit the chain on the canvas. Everything is editable in place until lock.
- **Live** — the same canvas with each node's data status: baseline weeks on file, use against the threshold, check-in response rate, the weekly outcome trend, open checklist items. Missing data says exactly what to upload.
- **Read** — the study report, not a second canvas view. While the rollout is ongoing it is a live report (war-room style: this week's reading, feed, chart, and the chain). When the rollout has ended it is the final report with the measurement model, calculations workbook, and PDF available to view and download. Before lock, Read is a preview of the chain and the reading that would appear.

The checklist and node details open as panels over Design/Live. Assistant stays the global dock. A study has one status (draft, ready to lock, live, ended), shown the same way everywhere.

**Nodes (the names users see):** Investment · People · Use · Outcomes · Value · Decision, plus lighter secondary nodes for Conditions and Experience. "Outcomes" is the canvas label for the Work outcomes layer; code keeps the neutral layer names. Graph kind for Decision stays `verdict`.

- **Investment:** the tool, agent or training; its cost; rollout dates; the study question.
- **People:** groups in two visibly different lanes: rollout groups ("gets it first") and comparison groups ("waits"). Group size shows on the node, and the privacy floor is enforced.
- **Use:** one per rollout group or agent, with its measure, cadence and use target.
- **Outcomes:** unit, which direction is good, data source, primary or secondary. The power check shows on the outcome it applies to.
- **Value:** one per outcome (already in dollars, converted with a rate, or not converted).
- **Decision:** the end of the chain — the reading and the owner's recorded choice.

**Allowed links:**

- Investment -> People: rollout groups only. In a staggered design, a waiting group joins on its later date.
- People (rollout) -> Use -> Outcomes -> Value -> Decision.
- People (comparison) -> Outcomes: the outcomes that group is compared on.
- Condition -> People or Use · Experience -> People.

Anything else is refused with a plain-language reason. There is no separate Comparison node: the lanes and their dates are the comparison design.

**Starting a rollout:** pick what the rollout is trying to learn, describe it in a sentence, and Assistant or a starter template drafts the whole chain on the canvas. Company, owner, dates and other details are filled in on the Investment node, not in a long form up front.

**Lock and go live:** a "what's missing" panel must be clear first: every outcome linked to use and to value (or marked not converted), every group at 5 or more, a comparison exists, every rate has a source and an owner, the use target is confirmed, the bar is confirmed, the cost comparison is confirmed, and the baseline is ready. After lock, Design is read-only; any change goes through a logged amendment that makes the reading "Can't tell yet".

Provide a keyboard-usable outline view of the same graph for accessibility.

### Between studies: the always-on layer (what the subscription pays for)

A study answers one investment decision and runs about 12 weeks. The subscription is for what happens between studies: it keeps a client ready for the next decision. Three workspace-level features, all outside any single study:

- **Always-on baseline.** The client picks teams and outcome metrics (from the function templates) to keep collecting every week, together with team-level AI use, through connectors or a regular CSV upload. When a new study starts, its Outcomes node can take the past weeks from a matching stream, so the baseline is ready on day one instead of after weeks of forward capture. Metric definitions are versioned with dates. Integrity rule: stream weeks dated before the rollout date count as baseline only when they were recorded under a metric definition that existed before the study was created; weeks after the rollout date loaded before lock still trigger the existing withhold rule; a definition changed to fit a study does not count. Default retention: the last 52 weeks.
- **AI portfolio and renewal calendar.** A registry of every AI investment (tool, agent or training): vendor, seats, cost, contract renewal date, owner, teams covered, team-level use against its threshold, spend, and study status (never studied, study live, or the latest verdict with its date). About 90 days before each renewal (configurable), it flags the investment and offers "Start a study," which opens a new study with the Investment node filled in and says whether an always-on baseline already exists. Use and spend here are context, not verdicts: the portfolio never labels an investment good or bad without a study (principle 1).
- **Benchmarks.** A client's results compared with anonymized results for similar roles and the same metric definitions at other clients, matched through role mapping (the ontology, O*NET otherwise). They come only from completed, locked studies of clients who agreed by contract to contribute (design partners already grant anonymized benchmark rights). A benchmark shows only when at least 5 companies contribute and every group in it passes the privacy floor; it shows ranges, never company names; otherwise it says "Not enough peers yet." Benchmarks appear in Read mode next to the client's own result. Demo benchmarks use clearly labeled sample peers.

These features feed studies; they never replace them. Only a study produces a keep / expand / cut verdict.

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
| **Study canvas** | One canvas with three modes (Design, Live, Read) to build, lock, monitor and read a study. Templates and Assistant produce starter graphs. Outline view for keyboard users. |
| **Value conversion** | A rates library: unit, source, date and owner for every rate; defaults labeled; client overrides logged; cost-effectiveness when no credible rate exists. |
| **Analysis** | Before/after with comparison (e.g., difference-in-differences); adoption segments (behavioral clustering of usage); cost per outcome for **human / human + AI / agent-only** work. Show ranges and confidence, not just point estimates. Per-link evidence status (measured / assumed / missing) and a verdict reason (use gap, outcome gap, value gap, chain holds). |
| **Decision report** | Opens with a one-page chain view. One-page executive summary + drill-downs. Three lenses on the same data: people/adoption (CHRO), portfolio/spend (Head of AI), operations/throughput (COO). Export to PDF/slides. |
| **Existing tools** | If a client already uses DX, Jellyfish, CloudZero, etc., import their exports rather than duplicating them. |
| **Always-on baseline** | Workspace-level weekly streams of chosen outcome metrics and team-level AI use, with versioned metric definitions, that a new study can draw its baseline from (section 4). |
| **AI portfolio and renewal calendar** | A registry of every AI investment with seats, cost, renewal date, team-level use and spend, and study status; alerts about 90 days before renewal; "Start a study" from any investment. |
| **Benchmarks** | Anonymized peer ranges by role and metric from completed, consented studies; shown only with at least 5 companies and every group over the floor. |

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
- A subscriber's next rollout or renewal starts with a baseline already on file.
- No renewal on the portfolio arrives without a study offer at least 90 days ahead.

## 8. Known risks to design around

- **Data access is slow** (client IT and security reviews) → CSV path and synthetic demo data from day one.
- **Small teams** make results noisy → power check up front; ranges in reports.
- **Employee trust** → group-level only; transparent notice.
- **Sensitive data types** (billing, code metadata, HR records) → minimize what's stored; keep sources separable; plan for SOC 2.
- **Vendor API changes** → isolate each connector so one breaking doesn't break the product.
- **Client-defined value drifts into vanity metrics** → lock the whole chain before go-live; every rate needs a source and an owner.
- **A canvas is harder than forms for non-technical users** → starter graphs from templates and Assistant, inline validation, an outline view.
- **Some roles have no credible dollar link** → cost-effectiveness is a complete answer; never invent a rate.
- **Clients see no reason to renew between rollouts** → the always-on layer (baseline, portfolio and renewal calendar, benchmarks) delivers value every week; studies are the deep dives it makes possible.
- **The portfolio drifts into another usage dashboard** → use and spend are shown as context; only studies give verdicts.
- **Benchmarks could identify a company or team** → only consented, completed studies; at least 5 companies; every group over the floor; ranges only.
- **Always-on data widens what is stored** → team-level only, versioned definitions, 52-week default retention, deletion on request.

## 9. Decisions made while building the MVP

- **Templates at full depth first:** HR, engineering, and customer support. Sales, finance/ops, and marketing ship with a core metric set and the shared pulse.
- **Grain of data:** team and wave. CSV uploads that contain names, emails, or employee ids drop those columns. Groups under 5 are hidden. The floor can be raised, not lowered.
- **Ontology:** O*NET-SOC titles and a short task list, behind one swappable module. AI-exposure tags are ours, not O*NET's. A match at 75% or better counts as automatic. A person still reviews the list.
- **Ontology (December 2026):** the product uses the occupational ontology from Yan Zhou's thesis, which links O*NET and ESCO task data, to map each job title to its tasks. Yan Zhou owns the intellectual property; HarrierStone uses it with his permission.
- **Connectors:** each source has to land in one common shape (team, period, how often, how broadly, spend, outcome). CSV is the working path, including a DX-style export. Live vendor APIs are not simulated. They stay unwired until a client grants read-only access.
- **Statistics:** difference-in-differences on weekly team results, with a 95% range and no p-value. Keep / expand / cut is withheld when there is no comparison group, the range cannot separate "nothing" from "a gain that would matter," the power check fails, the groups were already diverging, a group is under the floor, the pre-registration was amended, or the design was locked after measurement data was already loaded.
- **Agents:** measured on the same outcomes as a team. The agent's own cost leaves human pay out and is labeled as not comparable to a fully loaded person.
- **Pulses:** four original items (quality, effectiveness, cognitive load, autonomy), plus usefulness and confidence from December 2026; at most six, fixed across waves. They are not a published instrument, and they do not decide the study. Sending a wave is simulated in this preview.
- **Pricing:** still open. Spend, agents, and engineering stay in their own modules so they can be packaged separately later.
- **Beyond O*NET:** decided in December 2026: role mapping uses Yan Zhou's ontology (see Ontology (December 2026)). Only the mapping module needs to change.
- **Measurement model (December 2026):** HarrierStone's own three linked layers (Use -> Work outcomes -> Value) plus two secondary layers (Conditions, Experience). See section 2.
- **Setup experience (December 2026):** one canvas; the study graph is the source of truth; pages become views of it.
- **Canvas places (December 2026, Pass 3 follow-up):** blocks are 240 pixels wide (expanded groups 264) with a 120-pixel connector gap between columns (384 centers). Experience sits over Investment and Conditions over People at y 0; the main row starts at y 200; Waits stays 48 pixels under Gets it first as groups expand. Connectors are default bezier curves. Names wrap to two lines with an ellipsis; expand uses a chevron. Add team / outcome and Connect live in Details. Every block can be dragged in Build and Run; moves snap to 8 pixels and do not write post-live changes. Fit opens at least at 75% zoom.
- **Frame, type, and controls (December 2026):** product pages share one frame: 24 pixels from each window edge, 1392 pixels wide and centered past 1440. Header and study bar are 64 pixels; the lock bar is 48. Type uses 12, 14, 16, 20, 24, and 32 pixel sizes with weights 400, 500, and 600. Corners are 4 or 8 pixels, plus round for status dots and the Build / Run / Report switch. Lines are #e4e4e4. Buttons are primary, secondary, or text, at 32 or 40 pixels. Chips are status plus one category. Nothing in the product is all caps. Help sits in one line under the title. The canvas fills its area beside one Details line. Renewal cards share one size and scroll inside the frame. Template titles wrap, without block chips. Sign-in shows the logo. The home header turns solid white after the page scrolls. The assistant button uses the Harrier emblem.
- **Reading and owner decision (December 2026):** the product reports a reading against the bar (Cleared the bar, Below the bar, Can't tell yet, Not fairly tested). The owner records Keep, Expand, Cut, Change the rollout, or Extend, with a reason. Until then: "No decision yet". Checklist confirms bar, use target, and cost comparison before lock. Sample studies ship with cost lines, approved value rates, and ended studies each have a different reading plus a recorded decision. Shared sample studies are not persisted when edited; founders reset sample data from Settings.
- **Language (December 2026):** screens say The Quarry model and Assistant. Groups are Gets it first and Waits. The short survey is a check-in, the use bar is a use target, and sample studies are labeled Sample data. Empty states name the missing fact and where to add it. Dates use one format (Dec 9, 2026). Chart axes include the metric unit.
- **Verdict reasons (December 2026):** every keep / expand / cut names a use gap, outcome gap, value gap, or that the chain holds. A use gap is a reason on that verdict, not a separate verdict. Superseded for the end state by Reading and owner decision (December 2026); chain reasons still attach to a clear reading.
- **Use threshold (December 2026):** every new study starts at 50%. For people, that means at least half of the group that got the tool uses it in a typical week, averaged over the measurement weeks. For an agent, the agent handles at least half of the eligible work items. The label is "HarrierStone default" (a judgment call, not a research standard). The user can change it. It stays on the "what's missing" list until the user confirms it. Locking the chain locks the threshold. The study owner also sets what counts as use (daily, weekly or monthly, matched to how often the work happens). A threshold more than 20 percentage points from the default needs a one-line reason, saved with the study; the report shows the threshold, the default, who set it and when, any reason, and the actual use rate.
- **Conditions (December 2026):** the six check-in items stay the experience items (quality, effectiveness, cognitive load, autonomy, usefulness, confidence). Conditions are a setup checklist only.
- **Ontology build (December 2026):** `OntologyThesis/` at the repo root is Yan Zhou's thesis ontology. He owns the intellectual property; HarrierStone uses it with his permission. The folder is gitignored. A build script reads the thesis files and writes one compact JSON into `data/ontology.json`, including the ontology git commit as its version. The role-mapping module reads that JSON. A title that matches an occupation in the JSON uses it; every other title uses the existing O*NET list. The role map shows the source as "Ontology" or "O*NET". Coverage grows by rerunning the script.
- **Chain reason (December 2026):** a keep, expand, or cut names one reason. A use gap comes first, when use is under the confirmed bar. An outcome gap is next, when use cleared the bar and the outcome did not move in the agreed direction. A value gap is when the outcome moved and an agreed rate, or a metric already in dollars, does not cover the cost. A value marked not converted is a finished reading (cost per outcome) and can hold the chain. No reason is named while the verdict is withheld, including after an amendment.
- **Report and check-ins (December 2026):** the decision report and PDF open with a one-page chain view. Experience check-ins are six fixed items (quality, effectiveness, cognitive load, autonomy, usefulness, confidence). Conditions are a study-owner checklist only. The public demo opens on a study canvas.
- **Cost and value sources (December 2026):** each source declares how it connects, and the dialog shows only that method. Sign in (Microsoft, Google, Salesforce, GitHub) is one button, with the read-only access and the admin role. An admin key (OpenAI API, Anthropic API, Cursor) is a key, where to find it, and a read-only note. A contract (ChatGPT Enterprise, Microsoft 365 Copilot, Gemini, GitHub Copilot, Cursor seats) is price per seat per month, seats, start, renewal, and an optional file. A warehouse (Snowflake, BigQuery, Databricks) is an account, a read-only role, and a table. A file is a CSV now, or a weekly file in a shared folder later. Spend trackers (Zylo, Productiv), accounting (NetSuite, SAP, Workday Financials), and cloud bills (AWS, Azure, Google Cloud) are sources too. Every dialog can ask an admin by name and email; the block then says Waiting for that person. The investment lists licenses, usage, and training, each with its source, and the total per year and per week. A contract renewal fills the portfolio renewal calendar. Value keeps a rate and a unit. Finance can be asked to fill or approve it; Approve in the inspector stands in for that link and stores the owner, date, document, and status. The report says Approved by the name on the date, or Not yet approved. Suggestions are a loaded cost per hour by role (an average, never a person's pay), cost per ticket (support budget divided by tickets), and revenue per deal (average deal size times margin). A default rate is allowed and labeled Default, not approved by finance, so a study is not blocked while finance has not signed it.
- **Canvas places (December 2026):** the main row is Investment, People, Use, Outcomes, Value, and Decision (graph kind `verdict`). People is the group that gets the tool first. Conditions sits above People. Experience sits under the Investment. Waits sits under People. Lines stay free-form and attached to the blocks.
- **Template gallery (December 2026):** a template is a rollout type (how use is measured, the default use target, where use data comes from, and the study question). The function is chosen during setup, except where the rollout fixes it, and that function supplies the outcomes and their sources. The gallery is a category list and cards with a chain preview and a search box. Most used is a tab (Company-wide assistant, Coding assistant, Support agent), alongside the rollout categories and Your templates. The category list ends with Training and enablement. A category can be added. New template opens the canvas for that tab, and the chain is saved only after it is designed. Every template name can be edited. A new study opens with the blocks in one left-to-right order. Lines stay free-form and attached to the blocks. After a card, the function (skipped when the template fixes it) and the tool, then one sentence, and the canvas opens complete: groups from the org file or Team A and Team B, value as cost per outcome, check-in and conditions on (check-in off for an agent), and a baseline from a matching always-on stream when one exists. Each block is bound to its default source. A connected account is bound fully. Otherwise the block says Connect and opens the connect dialog.
- **Template-driven canvas (December 2026):** a study starts from a template or the one-sentence starter, which places every block. Add a team inside Gets it first or Waits (name, headcount, titles, or from a file). Add an outcome inside Outcomes by picking a metric for the function or defining one; its Value block is added with it. Add an agent inside Use on an agent study. Employee check-in and Conditions are switches in Study settings, on by default. Turning one off removes that block and its links; turning it on puts the block back in its usual place. Dragging a team between Gets it first and Waits changes who gets the tool and creates or removes its Use block, with the same rules as the inspector. Dragging a block into or out of a same-kind group changes membership. A free move is layout only. A link is drawn by hand only inside an open group, for example a team left off one outcome. Lines between groups stay automatic. An empty Waits group means everyone gets it at once, and the checklist warns instead of blocking. Superseded: dragging nodes from a palette, the user-facing names Start / People / Metrics / Results, Use as a field inside People, the Comparison -> People link, and the four-item sidebar.
- **Study questions (December 2026):** Start offers financial return, time to productivity, cost per outcome, and a work metric moved. Time to productivity is a new metric family (ramp time for new hires or new tool users). Implemented: `study.question`, `lib/starters.ts` (`applyStarter`, TTP metrics), new rollouts open on the canvas with a starter.
- **Baseline (December 2026):** History and Data merge into the Metrics node, which asks whether past weeks are on file. With none, HarrierStone captures the baseline forward and go-live waits. The default is 4 weeks; the user can change it. Fewer than 4 weeks is allowed down to 2 (the estimate needs two) and is flagged on the checklist and in the power check. Implemented: `design.baselineMode` (`past` | `forward`), `design.plannedBaselineWeeks`, go-live gates on `baselineReady`, and the Metrics panel hosts Outcomes + Baseline + Measure.
- **Checklist (December 2026):** one panel lists the recommended steps with check marks. Required items gate Lock and go live; recommended items (conditions, employee notice) show but do not block. Clicking an item selects the node that needs work. Implemented: `lib/checklist.ts`, `/checklist` route, canvas Checklist toggle, and `requiredChecklistGaps` on lock/go-live.
- **Consulting in the product (December 2026):** not in the product yet. HarrierStone's guidance happens outside it.

- **Value per outcome (December 2026):** one Value node per outcome. Values are not summed by default: the verdict's value check uses the primary outcome; other outcomes' values show beside it and join a total only when the study owner marks them as not overlapping. Implemented: `value-{metricId}` nodes, `joinsValueTotal`.
- **Decision node (December 2026):** the end of the chain is a Decision node (graph kind `verdict`) showing the reading and the owner's recorded choice, or "No decision yet". Implemented: `kind: "verdict"` on the graph; display name Decision.
- **Comparison wiring (December 2026):** only rollout groups connect to the Investment; comparison groups connect to the outcomes they are compared on. In a staggered design, the waiting group joins the Investment on its later date. There is no separate Comparison node. Implemented: `link` / `linkStaggeredJoin`, Use one per rollout group, lane layout (Gets it first / Waits), tidy-up.
- **One status (December 2026):** a study has one status (draft, ready to lock, live, ended), and every screen shows the same label. Implemented: `lib/status.ts` (`studyStatus`, `statusLabel`), `stage()` aligned, Rollouts and the study chrome use the same four labels. Week progress and paused sit as detail under Live, not as a second status.
- **Studio shell (December 2026):** the study screen is a full-width canvas with Design / Live / Read modes. Checklist and node details open as drawers. Assistant stays the global dock (not a studio-bar button). The old step sidebar is retired; `/studies/[id]` opens the canvas in the default mode for the study's status. "Unmarked" is replaced with "No decision yet". Headings use `modelHeading()` ("The Quarry model").
- **In-place editing (December 2026):** before lock, nodes rename on the canvas panel; links carry an editable rationale and task list; a use threshold more than 20pp from 50% needs a saved reason; secondary values can be marked as not overlapping to join a total. After lock, changes go through the existing amendment path.
- **One-minute start (December 2026):** new rollouts ask for the study question, one sentence, name, tool and function. A starter drafts the chain on the canvas. Company, owner, dates and cost are filled on the Investment node; Assistant refines from the same sentence.
- **Live and Read (December 2026):** Live keeps the canvas with a short data-status line on each node. Read is the study report (war room while ongoing; final DecisionView with model, PDF, and calculations when ended). `/studies/[id]/report` redirects to `?mode=read`. Rollouts list a compact chain miniature.

- **Subscription value (December 2026):** the subscription pays for the always-on layer between studies (always-on baseline, AI portfolio and renewal calendar, benchmarks; section 4); each study is a deep dive that layer makes possible. Implemented in the workspace: Portfolio home (`/rollouts`, nav label Portfolio) with status filters, Baseline streams (`/baseline`), renewal flags (default 90 days), Start a study prefills, Read-mode peer ranges. The first study may later be sold as a fixed-price project credited toward a subscription; not decided.
- **Baseline from streams (December 2026):** the "design was locked after measurement data was already loaded" withhold rule does not apply to always-on stream weeks dated before the rollout and recorded under a metric definition that existed before the study was created. Post-rollout weeks loaded before lock still withhold the verdict. A definition effective after the study was created does not count. Implemented: `classifyStreamWeek` / `attachStreamBaseline` in `lib/always-on.ts`, with tests for all three cases.
- **Portfolio home (December 2026):** Rollouts is renamed Portfolio. No separate Studies nav; filter by never studied / study live / ended. Use and spend are context only.
- **Benchmarks matching (December 2026):** peers require the same metric definition id and the same O*NET code on the main rollout role (largest treatment headcount). No metric-only fallback. Demo peers show a visible "Sample peers" label; data is tagged `demo: true` and never mixed with real clients.
- **One sample company, one tool per team (December 2026):** the demo is one company ("My company"); every portfolio-linked study belongs to it, and no team sits on two tools (training overlays its trained teams). Each investment records a go-live date, first-wave teams, and waiting teams. Streams are per function and cover all of its teams; use is stored per team, per investment, per week (agent: share of eligible work items handled; training: share completed), with none before go-live and none for waiting teams. Streams copy the linked study's rows inside its window and use the same seeded draws outside it, and portfolio use is computed from the stream (headcount-weighted, last 4 weeks), never typed in.
- **Company belongs to the account (December 2026):** Settings has one "Company name" (the default is "My company"); there is no separate workspace name. Studies never ask for a company: the new-study form, the Investment details, the checklist, and Assistant all skip it, and every study, report header, PDF title and file name, calculations workbook, and employee notice read it from the workspace. A company value stored on an old study is ignored. The app loads only the sample company's studies; the other sample companies stay as test fixtures. While the sample workspace is loaded, the header shows a "Sample data" tag next to the company name, and this is the only sample-data tag.
- **Explanations behind an (i) (December 2026):** method notes, model explanations, and long field help sit behind an (i) button next to the thing they explain, never inside a form label, so screens show results first.
- **No dot separators (December 2026):** UI text does not join items with " · ". Anything already shown nearby is dropped (the company in study headers, the tool on its own stream card, the node kind in node titles). Names sit on one line with muted context below; status and categories are small pills; numbers use a label above the value; dates read as phrases ("Renews Feb 7, 2027"); list metadata is aligned columns; breadcrumbs use "/". No other glyph stands in for the dot.
- **Black and white (December 2026):** the marketing pages use black #0A0A0A, white, and four grays only, with EB Garamond headlines, Public Sans body text, and IBM Plex Mono step labels. One line convention runs through the homepage, its icons, and every product chart: solid is the rollout, dotted gray is the comparison or baseline, vertical dots are go-live. In the product, black replaces the teal accent; color is kept only for result status (green good, rust for warnings and bad).
- **Homepage sections (December 2026):** each section fills the screen and the page scrolls normally. Between sections is a still dotted band, not an animated cut. A mark on the right shows which section is on screen. Research, Contact, and Demo stay fixed at the top right of the marketing pages, and they are absent from the demo.
- **Homepage demo (December 2026):** after the questions section, a white section plays five muted clips (describe, build, watch it run, read the result, plan renewals). A clip advances when it ends. The still under each clip is the frame just after the opening fade. Reduced motion shows that still and a play button instead of autoplay.
- **Private access (December 2026):** the public site links to Contact, not the product. A product address without a session redirects to Contact. Founders sign in at /access with OWNER_EMAILS and a bcrypt OWNER_PASSWORD_HASH. Guests use a signed invite from /access/invites and get their own sample workspace, reset every 24 hours, with uploads and connectors hidden and Assistant capped at 5,000 tokens for that session. Local dev stays open without signing in.
- **Node inspector (December 2026):** each canvas node opens an inspector with the same sections: name, that node's own setup, and its source. Run adds weeks received, the latest value, and the bar. Study-wide settings live in a header drawer. A node stores its source as an account connection or a CSV. Use and outcome nodes without a source are required before go-live. Connecting an account happens on the node. Live pulls are not wired; the connect dialog says so once.
- **Conditions (December 2026):** the five conditions sit in one collapsible group on the canvas, with one link into Use. Each condition is linked to every Use node of a group that gets the tool first, and the answers are per group. Access, training offered, and a clear AI policy are facts the owner marks, with an as-of date and an optional note. Manager support and time to learn are asked in the check-in on a 1 to 5 scale. The node shows that group's average and reply count, and hides both when the count is under the privacy floor.
- **Locked at go-live (December 2026):** the measurement design locks once, when the study goes live, and never unlocks. The tabs are Build, Run, and Report. Agree metrics and Confirm groups are not separate locks, and new amendments are refused. After go-live, names, notes, sources, uploads, conditions, value rates, and check-in sends stay editable and are listed with their date. New outcomes can be added, labeled Added after go-live, and are not used for the verdict. End study now closes the window early. Start a follow-up study copies the chain onto a new draft under the same investment and links the two studies.
- **People groups hold several titles (December 2026):** a group stores each title with its own headcount. The inspector lists every title, how that title matched (exact title, alternate title, or keyword rule), and whether the rollout and the hold-back share most of their occupations.
- **Groups simplify the canvas (December 2026):** a group holds one kind of block. Every study opens with collapsed groups for who gets it first, who waits, use, outcomes, value, and conditions. One line is drawn between two groups; the per-member links stay underneath for the analysis, and opening a group shows those links. The collapsed face is the name and a short count. The group inspector edits members in a table. Drag a block in or out. Split makes a second group. Ungroup is only for a group the user made. Gets it first and Waits have Add team. Outcomes has Add outcome. A failed link is a small note at the drop point. Kinds on the canvas are icons, and a source is a dot. A group's dot and source name follow the blocks inside it.
- **Source follows the block onto its group (December 2026):** choosing a source on a block updates that block and the group that holds it. The group dot is filled when every block in it has a source, and the name is the shared source, or "Several sources" when they differ. Sample rows stay in the report and do not stand in for that choice, so a demo canvas uses the same control as a live study. An uploaded file still counts as CSV.
- **Canvas tools and templates (December 2026):** on Build, before go-live, a drag on empty canvas selects, Shift-click adds, and Cmd or Ctrl A selects every node. Two or more selected nodes get Group, Duplicate, Delete, Align, and Distribute. A group is a labeled container that moves its children and can collapse to a count. Ungroup leaves the nodes where they are. Groups do not change the chain. A people group can split into named groups whose headcounts add up to the original, each keeping the arm and getting its own Use node when it gets the tool first. Merge is the reverse for the same arm and role. Undo and redo cover moves, adds, deletes, links, groups, and splits. A new study starts from a template card, then the one-sentence step. A draft or an ended study can save its chain, without measurement rows or people names, under Your templates. An investment from the portfolio opens the template for its function.

### Still open (December 2026)

- The final name of the model and of the product, and a trademark clearance search.
- Who owns the measurement model: kept flexible, to be decided with the co-founder.
- Whether the training-evaluation crosswalk appears in the client report or only in sales materials (decide after discovery interviews).
- Task-level use (which tasks AI is used for, reported for groups only) once connectors can provide it.
- How many contributing companies a benchmark needs once there are enough clients (5 is the starting rule), and the exact consent wording in client contracts.
- Which connectors the always-on baseline needs first, and whether clients without live connectors can keep a stream going with a monthly CSV.
- Whether the first study is sold as a fixed-price project credited toward a subscription (decide after discovery interviews).

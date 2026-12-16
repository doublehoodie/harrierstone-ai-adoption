# HarrierStone UI and language standard

Dec 15, 2026 @Paul

## How to use this standard

This doc sets the rules every product screen follows and lists what the audit found. I measured your repository at commit 9093703 on December 15, 2026, in Chromium at 1440 × 900 and 1280 × 800 pixels, using the sample workspace.

1. Export this doc as Markdown and save it in the repository as `docs/UI_STANDARD.md`.
2. Run the four Cursor passes in the last section, one at a time, in order.
3. After each pass, tell me. I'll pull the code and re-run the same measurements, so Cursor doesn't need to take screenshots.
4. From then on, start every user interface (UI) prompt to Cursor with "Follow docs/UI\_STANDARD.md."

**Scope:** product pages, sign-in and the home page layout. The home page wording is your own copy, so this standard leaves it alone unless it contradicts the product (see finding 10).

## What the audit found

These are ranked by how much they would hurt an investor demo. The first two are about the sample data, not the design, and they matter most.

1. **The sample studies no longer produce a reading.** Every sample study now shows a cost of $0.00, "No annual cost set" and "Not converted to money". The ChatGPT Enterprise study has ended but reports "No decision yet". The Resolve study shows "Weeks received: 0" while its header says "10 measurement weeks on file". The screenshots for your business plan showed finished readings, so the likely cause is today's cost and value commits (40628d3 and 9093703).
2. **Test edits are saved into the sample data.** The Cursor study's report lists 10 "Changes after go-live", all dated Dec 15, 2026, including sources set then cleared and an outcome called "Custom metric 5". `data/db.json` also holds 12 leftover studies: "Test", "Study", 4 called "New template", 2 "Cursor", 2 "Gemini", "Claude for marketing" and "ChatGPT Enterprise". A "Reset sample rollouts" button also shows to every visitor on the Portfolio.
3. **Canvas blocks overlap, and connectors cross them.**
   - Experience sits on top of Conditions, overlapping it by 51 × 45 pixels, in every sample study.
   - Three connectors pass through blocks they don't connect: Experience to Gets it first (through Conditions), Conditions to Use (through Experience) and Experience to Waits (through Use).
   - The investment block shows two connection dots on its right side, and its left dot sits on the first letter of its name. Gets it first also has two dots on its right side.
   - In Build mode, the investment connector starts 7 pixels from its dot. Every other connector starts 3 pixels away.
4. **The canvas opens cut off.**
   - With the Details panel open, Value and Verdict are cut off at the right edge on a 1440-pixel screen, and on a 1280-pixel laptop Verdict is off screen entirely.
   - Text inside blocks renders at about 10 pixels.
   - The minimap draws a 200 × 150 pixel gray box over the bottom-right corner.
5. **Page edges don't line up.** Left edges sit at:
   - 24 pixels for the header,
   - 160 for Portfolio, Baseline, New study and Settings,
   - 20 for the study bar, 22 for the report and 13 for the canvas.

   The Research page's logo sits at 160 instead of 24. Right edges land at 1416, 1420, 1418, 1280 and 1007. The canvas frame starts at y 251, while the Details panel's header line sits at about y 257.
6. **Lines fall between pixels.** The header's bottom line sits at y 79.8, the lock bar ends at y 196.5, and cards start at y 179.63, 195.78 and 211.23. A one-pixel border on a half pixel renders blurry and looks a pixel off from its neighbors. The cause is sizes set in rem units: the stylesheet uses 24 different font sizes, such as 0.86 rem (13.76 pixels) and 0.9 rem (14.4 pixels).
7. **Too many versions of the same thing.**
   - 10 corner radii in use: 2, 4, 6, 8, 10, 12, 14 and 16 pixels, plus round and pill shapes.
   - Buttons in 5 heights (32, 33, 34, 35 and 48 pixels) and 4 font weights (400, 550, 620 and 650).
   - Up to 7 border colors on a single page.
   - Two families of gray: neutral grays everywhere, and warm beiges on the renewal calendar.
8. **The renewal calendar looks broken.**
   - The first card is larger and sits 15 pixels higher than the others.
   - Dates move up when a name wraps to two lines.
   - The last card is cut off by its container, and on a 1280-pixel laptop the row runs off screen to 1695 pixels.
   - Cards fade out toward the right.
9. **Patterns that read as AI-generated.**
   - All-caps labels: 32 on the Baseline page and 24 on a report.
   - "i" info buttons: 8 on Baseline and 5 on a report.
   - Seven or eight colored chips on every template card.
   - A floating square assistant button on every page. You're keeping it, with the Harrier emblem as its icon.
   - Jargon chips like "Fragile", "Unmarked", "Sample peers" and "Primary".
10. **Words that confuse or contradict each other.**
    - "Not set. No source" next to "Not set. Entered", and "seats" in lowercase.
    - "Against its bar: No bar" and "Thursday's replies has not arrived."
    - "Unmarked", which the product plan already replaced with "No decision yet".
    - Dates written as "Wednesday Dec 9, 2026" and "Nov 30, 2026" in the same list.
    - Baseline chart axes (51.9, 41.5, 31.2) with no unit.
    - A template title cut off mid-word: "Company-wide assistant (on".
    - The home page says "The Quarry model", while the product says "The HarrierStone model".
11. **Home and sign-in.** The home page's fixed header has no background, so section text slides under the logo and links as you scroll. The sign-in page has no logo and no way back to the home page.

Findings 3 and 8 up close, in the ChatGPT Enterprise sample study and on the Portfolio, at 1440 × 900 pixels, Dec 15, 2026:

&#91;image: Canvas close-up: Experience overlaps Conditions, duplicate dots, and a dot on top of the block name\]

&#91;image: Renewal calendar: the first card is larger and higher, and the last card is cut off\]

**Not a problem:** the round "N" button at the bottom left is Next.js's development tool and does not appear in production.

## Layout, edges and lines

The goal is that any two edges that look like they should meet do meet, to the pixel.

- **One frame for every page.** Everything starts 24 pixels from the left of the window and ends 24 pixels from the right: header, study bar, lock bar, page titles, cards, canvas and report. On screens wider than 1440 pixels the frame stays 1392 pixels wide and centers. List pages drop their own 1120-pixel center column. Long text is capped at 720 pixels wide inside its box, but the box still starts at the frame.
- **Spacing comes from one scale:** 4, 8, 12, 16, 24, 32, 48 and 64 pixels. No other gaps or paddings.
- **Whole pixels only.** Font sizes, line heights, paddings and bar heights are set in pixels, not rem, so every edge lands on a whole pixel. Bar heights: header 64, study bar 64, lock bar 48.
- **One line style.** Every divider and card border is 1 pixel in the line gray (#e4e4e4). Black borders only mark the selected or focused item. A divider runs the full width of its container.
- **No box inside a box.** The canvas fills its area with no frame of its own, and the Details panel is separated from it by one vertical line. A panel header line continues the line next to it instead of stopping a few pixels short.
- **Rows line up.** Cards in a row share the same top and the same height, and the text inside them starts at the same place. Dates and labels sit at the top of the card, not pushed by the text below.
- **Nothing runs past the frame.** A row that doesn't fit wraps, or scrolls inside its own area with a visible edge. Nothing is cut off mid-card or faded out.
- **How it gets checked:** after each Cursor pass I run a measurement script. It checks that every bordered element sits on whole pixels, every left edge sits on the frame or a grid column, nothing passes the frame, and no canvas blocks overlap or get crossed by a connector.

## Type, color, buttons, chips and cards

**Type.** Public Sans across the product. The serif faces stay on the home page only. Weights are 400, 500 and 600, nothing else.

| Use | Size / line height (pixels) |
| --- | --- |
| Captions, chart labels | 12 / 16 |
| Labels, table text, buttons | 14 / 20 |
| Body text, field values | 16 / 24 |
| Section titles | 20 / 28 |
| Page titles | 24 / 32 |
| Report headline | 32 / 40 |

**Labels** are sentence case, 14 pixels, in the muted gray (#5f5f5f). Nothing in the product is set in all caps.

**Color:**

- Black, white and the neutral grays already in the theme: #0a0a0a for text, #5f5f5f for muted text, #a3a3a3 when disabled, #e4e4e4 for lines and #f4f4f4 for fills. Remove the warm beiges.
- Green (#1d6b3c) and rust (#9d4328) appear only on status dots and the word right next to them. The one exception: rust marks buttons that delete or remove (see Confirmations).
- Canvas block kinds keep their color as a 3-pixel stripe on the left edge, never as a fill. That means the blue Investment fill and the pink Experience fill go.

**Corners.** 4 pixels for buttons, inputs and chips. 8 pixels for cards, panels, menus and canvas blocks. Fully round only for status dots and the Build, Run and Report switch.

**Buttons.** Three kinds only:

- **Primary:** black with white text. At most one per area, such as one in the study bar and one in a panel.
- **Secondary:** white with a 1-pixel line border.
- **Text:** no border, underlined on hover.

They come in two heights: 32 pixels in bars and panels, 40 in forms. Labels are 14 pixels, weight 500, sentence case, and start with a verb ("Save template", "Start follow-up study"). Icon-only buttons are only for close, settings, zoom, fit, the floating assistant button, the add-a-renewal button on a calendar day, and the add-tool plus next to Renewal calendar, and each has a tooltip. Full-width black buttons appear only on sign-in.

**Confirmations.** Every delete, remove, stop, end, pause, disconnect or reset opens the shared confirmation dialog (`components/confirm-dialog.tsx`) before anything happens. Never use the browser's own pop-up.

- The title names the action and the item: "Delete Cursor for platform engineering?"
- The body says in one or two sentences what is lost or stops, then whether it can be undone.
- Anything that loses data (delete a study, remove a tool) also asks the person to type the item's name before the button turns on, and the server checks the typed name again.
- The confirm button repeats the action's label ("Delete study"). For delete and remove it is rust with white text, and the button that opens the dialog has rust text. Stop, end, pause, disconnect and reset keep the black button.
- Removing blocks on the canvas is the exception, because Undo brings them back.

**Chips.** Only for status ("Live", "Ended") and one category per item. At most two chips on any card, and never inside a sentence. "Sample data" stays in the header only.

**Info buttons.** Remove the "i" circles. The explanation becomes one line of help text under the title, or moves into the Details panel.

**Cards.** 1-pixel line border, 8-pixel corners and 16 pixels of padding (24 for large cards). No shadows, fades or enlarged selected cards: a selected card gets a black border.

**Empty states.** One sentence saying what's missing, plus one button that fixes it.

## Canvas

*Diagram: Every block has a fixed place, and connectors run in the gaps (Canvas layout · fixed columns and rows)*

- **Fixed places.** Columns run left to right: Investment, People, Use, Outcomes, Value, Decision. Gets it first sits in the main row with Waits directly under it, 32 pixels apart. Experience and Conditions sit in a row above. No two blocks ever overlap.
- **A grid.** Blocks snap to an 8-pixel grid. Blocks of the same kind are the same width, and blocks in the same row are the same height.
- **Connectors.** Each connector leaves from the center of a block's right-side dot and enters the center of the next block's left-side dot. It runs straight, or in right angles with rounded corners, through the gaps between blocks. It never crosses a block, and connectors going to the same block share one dot.
- **Dots.** One dot per side. Dots show on hover in Build and stay hidden in Run and Report.
- **Block content.** The name (14 pixels, weight 600) plus one status line (12 pixels, muted). No icons inside blocks: the block kind shows only as a 3-pixel colored stripe on the left. "Expand" is 12 pixels and sits on the same line as the name.
- **Decision block.** It shows the reading in one line, such as "Cleared the bar", and the owner's decision once it is recorded, such as "Keep, recorded by the study owner on Mar 3, 2027". It never shows a decision the product made on its own.
- **Readable on a laptop.** When the canvas opens, the whole chain fits the space left of the Details panel on a 1280 × 800 screen, and block text renders at 12 pixels or more. Fit to screen accounts for the panel's width.
- **Controls.** Zoom in, zoom out and fit to screen live in the canvas toolbar with the other canvas tools, not floating at the bottom left. The minimap is off by default.
- **Details panel.** It starts with the block's name, plus a small label for its kind (for example "Investment" over "Cursor"). It does not repeat "Details" above them.

## Language

**Rules:**

- **Plain words.** Use words a manager would use. Method terms stay in the report's method note.
- **Numbers carry their unit and period:** "34.7 hours per pull request", "$192,000 a year", "70% of people in a typical week". Chart axes carry their unit too.
- **One date format:** "Dec 9, 2026". Add the weekday only in schedules ("Wed, Dec 9").
- **Empty values say what's missing and where to add it,** for example "No contract yet. Add it in Investment." Never show "Not set", "None yet" or "N/A".
- **Sentence case** for every heading, label and button.
- **No** middle dots (·), em dashes, exclamation marks or emoji.
- **Buttons** start with a verb and name what they act on.
- **Errors** say what happened, then what to do.
- **One term per idea,** from the glossary below.

**Glossary:**

| Say | Don't say on screen |
| --- | --- |
| Gets it first | Rollout group, first wave, treatment |
| Waits | Comparison group, held back, control |
| Check-in | Pulse, survey |
| Measurement week | Week on file, weeks received |
| Use target | Use bar, threshold |
| Bar: the smallest change in the main outcome worth paying for | Improvement that would matter, minimum effect |
| Goal (optional): a level the owner hopes to reach | Target (for an outcome) |
| Reading: Cleared the bar, Below the bar, Can't tell yet or Not fairly tested | Verdict, result (as a label), Fragile |
| Decision, recorded by the owner: Keep, Expand, Cut, Change the rollout, Extend the study, or No decision yet | Verdict, recommendation, Unmarked |
| Source | Feed, stream (as a source name) |
| Sample data | Demo |
| The Quarry model | The HarrierStone model |
| Assistant | Kestrel, or any other persona name |

**Before and after** (strings found in the audit):

| Now | Change to |
| --- | --- |
| Not set. No source | No license count yet. Connect a source or enter it. |
| Not set. Entered | Not entered yet. |
| seats | Seats |
| Against its bar: No annual cost set | No annual contract yet, so spend can't be compared with plan. |
| Weeks received: 0 (next to "10 measurement weeks on file") | Measurement weeks: 10 (and fix the count) |
| Thursday's replies has not arrived. | Thursday's check-in replies haven't arrived yet. |
| File Thursday's replies | Add Thursday's replies |
| Record a check-in | Add check-in results |
| Unmarked | No decision yet |
| Fragile | Uncertain |
| Check-in below 40% | Check-in replies: 33% (below 40%) |
| Reset sample rollouts (shown to everyone) | Reset sample data (founders only, in Settings) |
| Wednesday Dec 9, 2026 | Dec 9, 2026 |
| 51.9 (chart axis) | 51.9 hours |
| IMPROVEMENT THAT WOULD MATTER, % | Bar: smallest change worth paying for (%) |
| Company-wide assistant (on | Company-wide assistant (one function at a time), wrapped to two lines |
| Verdict (block name) | Decision |

## Patterns that look AI-generated

None of these should appear anywhere in the product:

- Sparkle, wand, robot or star icons.
- Words like "AI-powered", "magic", "smart", "insights", "seamless", "unlock", "effortless" or "supercharge".
- Gradients, glows, frosted-glass blur, and shadows on cards.
- A floating chat button with a sparkle, robot or generic chat icon. The assistant keeps its floating button, with the Harrier emblem as its icon.
- All-caps labels above titles.
- Chips on everything, or more than two on one card.
- "i" info circles.
- Middle dots, em dashes, emoji and exclamation marks.
- Typing animations, or shimmering placeholders on content that has already loaded.
- Headers that repeat each other, such as "Details", then "INVESTMENT", then "Cursor".
- Text that explains the interface ("Opens the canvas. Save it after the chain is designed."), unless it's the only guidance on the screen.
- Celebration effects such as confetti.

## Cursor prompts

Run these four passes in order, one at a time, in plan mode. They come to about 5 to 7 working days, by my estimate. Commit after each pass and tell me, and I'll re-run the measurements before you start the next one.

**Opening lines for every pass:**

```
Follow docs/UI_STANDARD.md. Plan first and wait for my approval. Do not open a browser or take screenshots; I will check the result. Do not change the home page wording unless this prompt says so.
```

### Pass 1: Reading, decision and sample data (1 to 2 days)

```
Change how a study ends, then fix the sample workspace.
1. The product stops giving a verdict. It reports a reading against the bar the owner set before go-live, and a named person records the decision.
   - Bar: the smallest change in the main outcome worth paying for (today's "Improvement that would matter"). The checklist asks the owner to confirm the bar, the use target and the cost comparison before lock.
   - Goal (optional): a level the owner hopes to reach, such as "time to resolve under 1 hour". Show it as progress ("74% of the way to your goal"). It never changes the reading.
   - Reading, one of four: Cleared the bar (the whole 95% range is past the bar), Below the bar (the whole range falls short of it), Can't tell yet (the range straddles the bar) or Not fairly tested (use stayed below the use target). Keep naming where the chain broke (use, outcomes or value) and whether value covered cost.
   - Decision: the study owner records Keep, Expand, Cut, Change the rollout or Extend the study, with a one-sentence reason. The report shows the reading and the decision side by side, with who decided and when. Until then it shows "No decision yet". Recorded decisions go in the audit trail.
   - Rename the Verdict block to Decision, and update PRODUCT_PLAN.md to describe the reading and the decision.
2. Since commits 40628d3 and 9093703, every sample study shows a $0.00 cost, "No annual cost set" and "Not converted to money". Give each sample study its seat price, seat count, annual cost and an approved value rate through the new cost and value model. Each ended sample study then shows a reading and a recorded decision with a reason (a different reading in each), and the live Cursor study shows a running reading. Add a test that fails if any sample study has no cost or no value rate.
3. The Resolve study shows "Weeks received: 0" while its header says 10 measurement weeks. Make them agree.
4. Edits made while viewing the sample workspace must never be saved into the sample studies. Reseed so the Cursor study loses the 10 "Changes after go-live" dated Dec 15, 2026.
5. List the 12 non-sample studies in data/db.json (Test, Study, New template, Cursor, Gemini and others) and ask me before deleting them.
6. Show "Reset sample data" only to founders, in Settings, and remove "Reset sample rollouts" from the Portfolio.
```

### Pass 2: Frame, type, lines and components (about 2 days)

```
Apply the sections "Layout, edges and lines" and "Type, color, buttons, chips and cards" to the product pages.
1. In app/globals.css, replace rem sizes with the pixel type scale and the spacing scale. Keep two corner radii (4 and 8 pixels) plus round for status dots and the mode switch, one line color and the neutral grays. Remove the warm beige colors.
2. Use one 24-pixel frame on every page: header, study bar, lock bar, Portfolio, Baseline, New study, Settings, Research, report and canvas. Remove the 1120-pixel center column. Make the header 64 pixels tall, the study bar 64 and the lock bar 48.
3. Remove the inset frame around the canvas so it fills its area, separated from the Details panel by one line.
4. Buttons: three kinds and two heights, as in the standard. Chips: status and one category only, at most two per card. Remove every text-transform: uppercase. Replace each "i" info button with one line of help text.
5. Renewal calendar: equal cards with the same top and height, no enlarged first card, no fading, dates at the top of each card. The row scrolls inside the frame instead of being cut off.
6. Template cards: titles wrap instead of being cut off. Remove the block chips; the description already says what the template measures.
7. Sign-in page: add the logo, linking to the home page. Home page: give the fixed header a solid background once the page scrolls.
8. Keep the floating assistant button, and replace its icon with the Harrier emblem from the logo.
```

### Pass 3: Canvas (1 to 2 days)

```
Apply the section "Canvas".
1. Lay blocks out in fixed columns and rows on an 8-pixel grid: Investment, People, Use, Outcomes, Value and Decision from left to right. Put Waits directly under Gets it first, 32 pixels apart, and Experience and Conditions in a row above. Add a test on the layout positions that fails if any two blocks overlap, in any sample study or template.
2. Use smoothstep edges (right angles with rounded corners) routed through the gaps, from dot center to dot center, so no connector crosses a block.
3. Use one dot per side. Remove the duplicate dots on Investment and Gets it first, and keep the left dot off the block name. Show dots on hover in Build, and hide them in Run and Report.
4. Blocks show the name at 14 pixels, weight 600, plus one status line at 12 pixels. Remove the icons and the blue and pink fills, and show the kind as a 3-pixel left stripe.
5. On open and on fit to screen, fit the whole chain into the space left of the Details panel, so it fits a 1280 x 800 screen with text at 12 pixels or more.
6. Move zoom and fit into the canvas toolbar, and turn the minimap off.
7. In the Details panel, start with the block's name under a small kind label, and drop the "Details" heading.
```

### Pass 4: Language (about 1 day)

```
Apply the sections "Language" and "Patterns that look AI-generated" to every string in app/ and components/ (product pages only).
1. Make every change in the before-and-after table.
2. Apply the glossary: replace each term in the "Don't say" column with the term in the "Say" column. For the model name, use "The Quarry model" everywhere, including the home page and PRODUCT_PLAN.md. The product currently shows "The HarrierStone model" through modelHeading().
3. Fix any other string that breaks a rule: units on numbers and chart axes, one date format, empty states that say what's missing and where to add it, sentence case, and no middle dots or em dashes.
4. Rename Kestrel to "Assistant" in every string a user sees, including the home page, and update PRODUCT_PLAN.md to match. File and function names can stay.
5. In your reply, list any string you weren't sure how to fix.
```

The model name is decided: The Quarry model.

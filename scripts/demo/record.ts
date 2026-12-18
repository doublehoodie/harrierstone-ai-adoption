/**
 * Records the homepage demo clips against a running dev server, then renders them.
 *
 *   npx tsx scripts/demo/record.ts [clip names...] [--out public/demo] [--base http://localhost:3000]
 *
 * Needs Playwright's Chromium (npx playwright install chromium) and Python 3 with Pillow.
 * The Sample company is read-only, so recording it changes no data.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import path from "node:path"
import ffmpegPath from "ffmpeg-static"
import { chromium, type Page } from "playwright"
import { Clip, HEIGHT, WIDTH } from "./recorder"

const args = process.argv.slice(2)
const flag = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const BASE = flag("base", "http://localhost:3000")
const OUT = flag("out", "public/demo")
const CAPTURE = "scripts/demo/.capture"

const node = (page: Page, title: string) =>
  page.locator(".react-flow__node").filter({ has: page.getByText(title, { exact: true }) }).first()

const CLIPS: Record<string, { file: string; record: (clip: Clip, page: Page) => Promise<void> }> = {
  live: {
    file: "03_live_canvas",
    async record(clip, page) {
      await clip.goto(`${BASE}/studies/meridian/canvas?mode=run`)
      clip.hold(900)
      await clip.click(node(page, "3 teams"), { after: 900 })
      clip.zoom({ x: 760, y: 360 }, 1.35, 1000)
      clip.hold(700)
      await clip.click(node(page, "3 outcomes, 1 main"), { after: 1100 })
      clip.markPoster()
      clip.unzoom(800)
      clip.hold(500)
      await clip.click(page.getByRole("tab", { name: "Report", exact: true }).first(), { wait: 1500, after: 600 })
      await clip.zoomTo(page.getByText(/so far \(95% range/).first(), 1.7, 1000)
      clip.hold(2200)
      clip.unzoom(800)
      clip.hold(700)
    },
  },
  report: {
    file: "04_report",
    async record(clip, page) {
      await clip.goto(`${BASE}/studies/brightline/canvas?mode=report`)
      clip.hold(700)
      await clip.move({ x: 330, y: 300 }, 800)
      clip.zoom({ x: 360, y: 330 }, 1.7, 1000)
      clip.hold(2000)
      clip.markPoster()
      clip.unzoom(800)
      clip.hold(500)
      await clip.scroll(700, { selector: ".studio-read", ms: 1500 })
      clip.hold(600)
      await clip.move({ x: 560, y: 430 }, 700)
      await clip.move({ x: 1180, y: 520 }, 1400)
      clip.hold(1400)
    },
  },
  portfolio: {
    file: "05_portfolio_baseline",
    async record(clip, page) {
      await clip.goto(`${BASE}/rollouts`)
      clip.hold(900)
      clip.markPoster()
      await clip.move(page.getByText("Claude", { exact: true }).first(), 800)
      clip.hold(400)
      await clip.click(page.locator("a").filter({ hasText: "Resolve AI" }).first(), { after: 1300 })
      await clip.click(page.locator(".renewal-calendar-head a.kicker").first(), { wait: 1200, after: 1100 })
      await clip.click(page.getByRole("link", { name: "Next month" }).first(), { after: 1100 })
      await clip.click(page.getByRole("link", { name: "Next month" }).first(), { after: 1400 })
    },
  },
}

async function main() {
  const names = args.filter((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"))
  const chosen = names.length > 0 ? names : Object.keys(CLIPS)
  const unknown = chosen.filter((name) => !CLIPS[name])
  if (unknown.length > 0) throw new Error(`Unknown clip: ${unknown.join(", ")}. Clips: ${Object.keys(CLIPS).join(", ")}`)
  if (!ffmpegPath) throw new Error("ffmpeg-static has no binary for this machine.")
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const name of chosen) {
      const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 })
      const page = await context.newPage()
      const clip = new Clip(page, name, CAPTURE)
      await CLIPS[name].record(clip, page)
      clip.save()
      await context.close()
      const file = CLIPS[name].file
      execFileSync(
        "python3",
        ["scripts/demo/render.py", path.join(CAPTURE, name), path.join(OUT, `${file}.mp4`), path.join(OUT, `${file}_poster.jpg`), ffmpegPath],
        { stdio: "inherit" },
      )
    }
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

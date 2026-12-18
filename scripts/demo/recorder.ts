/**
 * Scripted capture for the homepage demo clips.
 *
 * A clip runs on virtual time: each step adds the milliseconds it should take on screen, and takes a sharp
 * screenshot of a 1440 x 810 window at double resolution once the page has settled. Server speed never shows.
 * The cursor, click ripples, drag labels and zooms are written to a timeline that scripts/demo/render.py draws.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Locator, Page } from "playwright"

export const WIDTH = 1440
export const HEIGHT = 810

/** Hides the Next.js development button and the canvas minimap. */
export const HIDE_CSS = `
nextjs-portal, [data-nextjs-toast], .react-flow__minimap { display: none !important; }
* { caret-color: transparent !important; }
`

type Target = Locator | { x: number; y: number }

interface Keyframe {
  t: number
  x: number
  y: number
}

interface Zoom {
  t: number
  ms: number
  cx: number
  cy: number
  scale: number
}

export class Clip {
  t = 0
  private x: number
  private y: number
  private count = 0
  private readonly shots: { t: number; file: string }[] = []
  private readonly cursor: Keyframe[] = []
  private readonly clicks: { t: number; x: number; y: number }[] = []
  private readonly zooms: Zoom[] = []
  private readonly labels: { start: number; end: number; text: string }[] = []
  private poster: number | null = null
  private readonly dir: string

  constructor(
    readonly page: Page,
    readonly name: string,
    root: string,
    start: { x: number; y: number } = { x: WIDTH * 0.72, y: HEIGHT * 0.62 },
  ) {
    this.dir = path.join(root, name)
    rmSync(this.dir, { recursive: true, force: true })
    mkdirSync(this.dir, { recursive: true })
    this.x = start.x
    this.y = start.y
    this.cursor.push({ t: 0, x: this.x, y: this.y })
  }

  /** Waits in real time for the page, without adding screen time. */
  async settle(ms = 400): Promise<void> {
    await this.page.waitForTimeout(ms)
  }

  async shot(): Promise<void> {
    const file = `${String(this.count++).padStart(4, "0")}.png`
    await this.page.screenshot({ path: path.join(this.dir, file) })
    this.shots.push({ t: this.t, file })
  }

  /** Screen time with nothing happening. */
  hold(ms: number): void {
    this.t += ms
  }

  markPoster(): void {
    this.poster = this.t
  }

  async goto(url: string, settleMs = 900): Promise<void> {
    await this.page.goto(url, { waitUntil: "networkidle" })
    await this.page.addStyleTag({ content: HIDE_CSS })
    await this.settle(settleMs)
    await this.shot()
  }

  async point(target: Target): Promise<{ x: number; y: number }> {
    if ("x" in target && "y" in target && typeof target.x === "number") return target as { x: number; y: number }
    const locator = target as Locator
    await locator.scrollIntoViewIfNeeded()
    const box = await locator.boundingBox()
    if (!box) throw new Error(`${this.name}: nothing to point at`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  async move(target: Target, ms = 650): Promise<void> {
    const { x, y } = await this.point(target)
    this.cursor.push({ t: this.t, x: this.x, y: this.y })
    this.t += ms
    this.cursor.push({ t: this.t, x, y })
    this.x = x
    this.y = y
    await this.page.mouse.move(x, y)
    await this.settle(150)
    await this.shot()
  }

  async click(target: Target, options: { ms?: number; wait?: number; after?: number } = {}): Promise<void> {
    await this.move(target, options.ms ?? 650)
    this.t += 140
    this.clicks.push({ t: this.t, x: this.x, y: this.y })
    await this.page.mouse.click(this.x, this.y)
    await this.page.waitForLoadState("networkidle").catch(() => undefined)
    await this.page.addStyleTag({ content: HIDE_CSS }).catch(() => undefined)
    await this.settle(options.wait ?? 700)
    this.t += 160
    await this.shot()
    this.t += options.after ?? 500
  }

  /** Types a couple of letters at a time, with a screenshot after each. */
  async type(text: string, options: { chunk?: number; stepMs?: number } = {}): Promise<void> {
    const chunk = options.chunk ?? 2
    const stepMs = options.stepMs ?? 85
    for (let index = 0; index < text.length; index += chunk) {
      await this.page.keyboard.type(text.slice(index, index + chunk))
      await this.settle(40)
      this.t += stepMs
      await this.shot()
    }
  }

  async select(target: Locator, value: string, options: { after?: number } = {}): Promise<void> {
    await this.click(target, { after: 250 })
    await target.selectOption({ label: value })
    await this.settle(500)
    this.t += 200
    await this.shot()
    this.t += options.after ?? 400
  }

  /** Scrolls an element (the app's main pane by default) in small steps. */
  async scroll(dy: number, options: { selector?: string; ms?: number } = {}): Promise<void> {
    const selector = options.selector ?? ".app-main"
    const ms = options.ms ?? 1200
    const steps = Math.max(6, Math.round(ms / 50))
    for (let index = 1; index <= steps; index++) {
      const eased = ease(index / steps) - ease((index - 1) / steps)
      await this.page.evaluate(
        ([sel, by]) => {
          const element = document.querySelector(sel as string)
          if (element) element.scrollBy(0, by as number)
          else window.scrollBy(0, by as number)
        },
        [selector, dy * eased],
      )
      await this.settle(30)
      this.t += ms / steps
      await this.shot()
    }
  }

  /** Drags with a label following the cursor. */
  async drag(from: Target, to: Target, label: string, ms = 1100): Promise<void> {
    const start = await this.point(from)
    const end = await this.point(to)
    await this.move(start)
    this.t += 120
    await this.page.mouse.down()
    const begin = this.t
    const steps = Math.max(8, Math.round(ms / 60))
    for (let index = 1; index <= steps; index++) {
      const e = ease(index / steps)
      const x = start.x + (end.x - start.x) * e
      const y = start.y + (end.y - start.y) * e
      this.cursor.push({ t: this.t, x: this.x, y: this.y })
      this.t += ms / steps
      this.cursor.push({ t: this.t, x, y })
      this.x = x
      this.y = y
      await this.page.mouse.move(x, y)
      await this.settle(30)
      await this.shot()
    }
    await this.page.mouse.up()
    this.labels.push({ start: begin, end: this.t, text: label })
    await this.settle(600)
    this.t += 200
    await this.shot()
  }

  /** Eases the view toward a part of the page. Scale 1 is the whole window. Adds no screen time. */
  zoom(center: { x: number; y: number }, scale: number, ms = 900): void {
    this.zooms.push({ t: this.t, ms, cx: center.x, cy: center.y, scale })
  }

  async zoomTo(target: Locator, scale: number, ms = 900): Promise<void> {
    const box = await target.boundingBox()
    if (!box) throw new Error(`${this.name}: nothing to zoom to`)
    this.zoom({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, scale, ms)
  }

  unzoom(ms = 900): void {
    this.zoom({ x: WIDTH / 2, y: HEIGHT / 2 }, 1, ms)
  }

  save(tail = 900): void {
    this.t += tail
    const timeline = {
      name: this.name,
      width: WIDTH,
      height: HEIGHT,
      duration: Math.round(this.t),
      poster: this.poster,
      shots: this.shots,
      cursor: this.cursor,
      clicks: this.clicks,
      zooms: this.zooms,
      labels: this.labels,
    }
    writeFileSync(path.join(this.dir, "timeline.json"), JSON.stringify(timeline, null, 1))
  }
}

export function ease(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

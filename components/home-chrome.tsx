"use client"

import { useEffect, useState } from "react"
import { HomeBar } from "@/components/home-bar"

/** Logo and the page mark. They follow ordinary scrolling; nothing is animated. */
export function HomeChrome() {
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState(0)
  const [count, setCount] = useState(1)

  useEffect(() => {
    const scroller = document.querySelector(".app-main")
    if (!scroller) return
    const main = scroller

    function sections(): HTMLElement[] {
      return [...main.querySelectorAll<HTMLElement>(".home > section")]
    }

    function onScroll() {
      const list = sections()
      setCount(list.length || 1)
      const edge = main.getBoundingClientRect().top + 80
      let index = 0
      let theme: "dark" | "light" = "dark"
      list.forEach((section, i) => {
        const box = section.getBoundingClientRect()
        if (box.top <= edge && box.bottom > edge) {
          index = i
          theme = section.dataset.theme === "light" ? "light" : "dark"
        }
      })
      setActive(index)
      const max = main.scrollHeight - main.clientHeight
      setProgress(max <= 0 ? 0 : main.scrollTop / max)
      const scrolled = main.scrollTop > 0 ? "1" : "0"
      if (document.documentElement.dataset.scrolled !== scrolled) {
        document.documentElement.dataset.scrolled = scrolled
        window.dispatchEvent(new Event("home-scroll"))
      }
      if (document.documentElement.dataset.corner !== theme) {
        document.documentElement.dataset.corner = theme
        window.dispatchEvent(new Event("corner-tone"))
      }
    }

    onScroll()
    main.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      main.removeEventListener("scroll", onScroll)
      delete document.documentElement.dataset.corner
      delete document.documentElement.dataset.scrolled
      window.dispatchEvent(new Event("corner-tone"))
      window.dispatchEvent(new Event("home-scroll"))
    }
  }, [])

  function go(index: number) {
    const main = document.querySelector(".app-main")
    const section = main?.querySelectorAll<HTMLElement>(".home > section")[index]
    if (!main || !section) return
    const top = section.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop
    main.scrollTo({ top, behavior: "auto" })
  }

  const max = Math.max(1, count - 1)

  return (
    <>
      <HomeBar />
      <div
        className="home-progress"
        role="progressbar"
        aria-label="Page"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={active + 1}
      >
        <span className="home-progress-line" />
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            className={i === active ? "on" : undefined}
            style={{ top: `${(i / max) * 100}%` }}
            aria-label={`Page ${i + 1}`}
            onClick={() => go(i)}
          />
        ))}
        <span className="home-progress-thumb" style={{ top: `${progress * 100}%` }} />
      </div>
    </>
  )
}

"use client"

import Link from "next/link"
import { useLayoutEffect, useRef } from "react"

export type RenewalTile = {
  id: string
  href: string
  when: string
  tool: string
  meta: string
}

const REACH = 170

export function RenewalRail({ tiles }: { tiles: RenewalTile[] }) {
  const railRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const rail = railRef.current
    if (!rail) return
    let frame = 0
    let lead = 0

    const place = () => {
      const nodes = [...rail.querySelectorAll<HTMLElement>("[data-renewal]")]
      if (nodes.length === 0) return
      const scroll = rail.scrollLeft
      let next = 0
      let nextDist = Infinity
      const distances = nodes.map((node, index) => {
        const dist = Math.abs(node.offsetLeft - scroll)
        if (dist < nextDist) {
          nextDist = dist
          next = index
        }
        return dist
      })
      const held = nodes[lead]
      if (held && Math.abs(held.offsetLeft - scroll) < nextDist + 28) next = lead
      lead = next

      nodes.forEach((node, index) => {
        const away = Math.min(1, distances[index] / REACH)
        const scale = 1 - away * 0.1
        const fade = Math.min(1, distances[index] / 860)
        const opacity = index === lead ? 1 : 1 - fade * 0.58
        node.style.transform = `scale(${scale.toFixed(3)})`
        node.style.opacity = opacity.toFixed(3)
        node.classList.toggle("lead", index === lead)
      })
    }

    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }

    rail.scrollLeft = 0
    place()
    rail.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(frame)
      rail.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [tiles])

  return (
    <div className="renewal-rail" ref={railRef}>
      {tiles.map((tile, index) => (
        <Link
          key={tile.id}
          href={tile.href}
          data-renewal=""
          className={index === 0 ? "renewal-tile lead" : "renewal-tile"}
        >
          <span className="renewal-when">{tile.when}</span>
          <strong>{tile.tool}</strong>
          <span className="renewal-meta">{tile.meta}</span>
        </Link>
      ))}
    </div>
  )
}

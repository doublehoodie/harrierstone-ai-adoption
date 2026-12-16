"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"

/** Research, Book a demo and Sign in. Fixed at the top right of the marketing pages only. */
export function CornerNav() {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  const [tone, setTone] = useState<"dark" | "light">(path === "/" ? "dark" : "light")
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    function read() {
      setTone(document.documentElement.dataset.corner === "dark" ? "dark" : "light")
      setScrolled(document.documentElement.dataset.scrolled === "1")
    }
    read()
    window.addEventListener("corner-tone", read)
    window.addEventListener("home-scroll", read)
    return () => {
      window.removeEventListener("corner-tone", read)
      window.removeEventListener("home-scroll", read)
    }
  }, [path])

  const onDark = path === "/" && tone === "dark" && !scrolled
  if (!marketing) return null

  return (
    <nav className={`corner-nav no-print${onDark ? " on-dark" : ""}${scrolled ? " scrolled" : ""}`} aria-label="Company">
      <Link href="/research">Research</Link>
      <Link href="/contact">Book a demo</Link>
      <Link href="/signin">Sign in</Link>
    </nav>
  )
}

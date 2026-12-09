"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { demoLocked } from "@/lib/demo-lock"

/** Research, Contact, and Demo. Fixed at the top right of the marketing pages only. */
export function CornerNav() {
  const path = usePathname()
  const marketing = path === "/" || path.startsWith("/research") || path.startsWith("/contact")
  const [tone, setTone] = useState<"dark" | "light">(path === "/" ? "dark" : "light")

  useEffect(() => {
    function read() {
      setTone(document.documentElement.dataset.corner === "dark" ? "dark" : "light")
    }
    read()
    window.addEventListener("corner-tone", read)
    return () => window.removeEventListener("corner-tone", read)
  }, [path])

  const onDark = path === "/" && tone === "dark"
  if (!marketing) return null

  return (
    <nav className={`corner-nav no-print${onDark ? " on-dark" : ""}`} aria-label="Company">
      <Link href="/research">Research</Link>
      <Link href="/contact">Contact</Link>
      {demoLocked() ? null : <Link href="/studies/meridian/canvas">Demo</Link>}
    </nav>
  )
}

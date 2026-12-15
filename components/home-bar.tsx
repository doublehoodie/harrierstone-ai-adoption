"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

/** The logo, fixed at the top left. It turns white on dark sections. */
export function HomeBar() {
  const [tone, setTone] = useState<"dark" | "light">("dark")
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    function read() {
      setTone(document.documentElement.dataset.corner === "light" ? "light" : "dark")
      setScrolled(document.documentElement.dataset.scrolled === "1")
    }
    read()
    window.addEventListener("corner-tone", read)
    window.addEventListener("home-scroll", read)
    return () => {
      window.removeEventListener("corner-tone", read)
      window.removeEventListener("home-scroll", read)
    }
  }, [])

  return (
    <header className={`no-print home-logo${tone === "dark" && !scrolled ? " on-dark" : ""}${scrolled ? " scrolled" : ""}`}>
      <Link href="/" className="wordmark" aria-label="HarrierStone">
        <img src="/harrierstone-logo.png" alt="" className="logo" />
      </Link>
    </header>
  )
}

"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

/** The logo, fixed at the top left. It turns white on dark sections. */
export function HomeBar() {
  const [tone, setTone] = useState<"dark" | "light">("dark")

  useEffect(() => {
    function read() {
      setTone(document.documentElement.dataset.corner === "light" ? "light" : "dark")
    }
    read()
    window.addEventListener("corner-tone", read)
    return () => window.removeEventListener("corner-tone", read)
  }, [])

  return (
    <header className={`no-print home-logo${tone === "dark" ? " on-dark" : ""}`}>
      <div className="shell flex items-center py-4">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
      </div>
    </header>
  )
}

import Link from "next/link"
import { demoLocked } from "@/lib/demo-lock"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="market-inner site-footer-row">
        <div>
          <p>HarrierStone</p>
          <p className="site-footer-note">New York</p>
          <p className="site-footer-note">
            <Link href="/research#mapping">Mapping research by Yan Zhou is in progress.</Link>
          </p>
        </div>
        <nav className="site-footer-nav" aria-label="Company">
          <Link href="/research">Research</Link>
          <Link href="/contact">Contact</Link>
          {demoLocked() ? null : <Link href="/studies/meridian/canvas">Demo</Link>}
        </nav>
      </div>
    </footer>
  )
}

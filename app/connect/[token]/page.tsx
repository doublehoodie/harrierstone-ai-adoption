import type { Metadata } from "next"
import Link from "next/link"
import { ConnectByLink } from "@/components/connect-by-link"
import { CLOSED_MESSAGE, inviteState } from "@/lib/connector/redeem"
import { liveAdapter } from "@/lib/connector/registry"
import { database } from "@/lib/db"

export const metadata: Metadata = { title: "Connect", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** A connect link: no account needed. Shows what is asked for before anyone enters a key. */
export default async function ConnectPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const state = await inviteState(database(), token, new Date())
  const adapter = state.state === "open" ? liveAdapter(state.adapterId) : null

  return (
    <div className="shell py-16">
      <div className="market-inner narrow stack">
        <Link href="/" className="wordmark" aria-label="HarrierStone">
          <img src="/harrierstone-logo.png" alt="" className="logo" />
        </Link>
        <h1 className="page-title">{adapter ? `Connect ${adapter.name}` : "Connect"}</h1>
        {state.state !== "open" || !adapter ? (
          <p className="lede">{state.state === "open" ? CLOSED_MESSAGE.invalid : CLOSED_MESSAGE[state.state]}</p>
        ) : (
          <>
            <p className="lede">
              {state.createdByEmail ?? "Someone"} at <strong>{state.companyName}</strong> asked you to connect their {adapter.name} account to HarrierStone, so it can measure how the company uses it.
            </p>
            <section className="stack">
              <h2 className="font-semibold">What to make</h2>
              <ol className="data-steps">
                {adapter.setup.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
            </section>
            <section className="stack">
              <h2 className="font-semibold">What HarrierStone can do with it</h2>
              <ul className="data-steps">
                {adapter.permissions.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className="text-sm text-muted">The key is encrypted before it's stored, never shown again, and deleted when the company disconnects. This link works once.</p>
            </section>
            <ConnectByLink token={token} keyName={adapter.keyName} />
          </>
        )}
      </div>
    </div>
  )
}

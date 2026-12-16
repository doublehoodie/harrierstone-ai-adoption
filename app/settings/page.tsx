import Link from "next/link"
import { CalendarFeed } from "@/components/calendar-feed"
import { ConnectedAccounts } from "@/components/connector-list"
import { SampleDataControls } from "@/components/client"
import { Icon, type IconName } from "@/components/icon"
import { SettingsForm } from "@/components/settings-form"
import { connectableSources } from "@/lib/connectors"
import { currentSession } from "@/lib/session"
import { getWorkspace } from "@/lib/store"
import { connectedCount } from "@/lib/workspace"

function timeZones(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone")
  return zones.includes(current) ? zones : [current, ...zones]
}

const SECTIONS: { id: string; label: string; icon: IconName }[] = [
  { id: "general", label: "General", icon: "general" },
  { id: "connectors", label: "Connectors", icon: "connectors" },
  { id: "privacy", label: "Privacy", icon: "privacy" },
]

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams
  const session = await currentSession()
  const guest = session?.role === "guest"
  const founder = session?.role === "founder"
  const sections = guest ? SECTIONS.filter((item) => item.id !== "connectors") : SECTIONS
  const current = sections.some((item) => item.id === section) ? section! : "general"
  const workspace = await getWorkspace()
  const sources = connectableSources()
  const on = connectedCount(workspace, sources.map((source) => source.id))

  return (
    <div className="study-frame">
      <div className="shell study-frame-inner">
      <h1 className="screen-title">Settings</h1>
      <div className="settings-shell">
        <nav className="settings-nav" aria-label="Settings">
          {sections.map((item) => (
            <Link key={item.id} href={`/settings?section=${item.id}`} className={item.id === current ? "settings-link active" : "settings-link"} aria-current={item.id === current ? "page" : undefined}>
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
              {item.id === "connectors" && <span className="settings-count">{on}</span>}
            </Link>
          ))}
        </nav>
        <div className="study-content">
          {current === "general" && (
            <section className="card stack">
              <h2 className="font-semibold">General</h2>
              <SettingsForm workspace={workspace} mode="general" zones={timeZones(workspace.timeZone)} />
              {!guest && !workspace.sample && (
                <div className="stack" style={{ marginTop: 24 }}>
                  <h3 className="font-semibold">Calendar feed</h3>
                  <CalendarFeed token={workspace.calendarToken} />
                </div>
              )}
              {founder && (
                <div className="stack" style={{ marginTop: 24 }}>
                  <h3 className="font-semibold">Sample data</h3>
                  <SampleDataControls viewing={workspace.sample} />
                </div>
              )}
            </section>
          )}
          {current === "privacy" && (
            <section className="card stack">
              <h2 className="font-semibold">Privacy</h2>
              <SettingsForm workspace={workspace} mode="privacy" zones={[]} />
            </section>
          )}
          {current === "connectors" && (
            <div className="stack">
              <ConnectedAccounts sources={sources} connections={workspace.connections} />
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  )
}

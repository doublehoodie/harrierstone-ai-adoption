import type { Metadata } from "next"
import { EB_Garamond, IBM_Plex_Mono, Newsreader, Public_Sans } from "next/font/google"
import { CornerNav } from "@/components/corner-nav"
import { KestrelDock } from "@/components/kestrel-panel"
import { Shell } from "@/components/shell"
import { ViewerProvider } from "@/components/viewer"
import { GUEST_KESTREL_CAP, kestrelTokenCap } from "@/lib/kestrel"
import { CAPABILITIES, capabilitiesOf } from "@/lib/permissions"
import { currentAccess, getWorkspace } from "@/lib/store"
import "./globals.css"

const sans = Public_Sans({ subsets: ["latin"], variable: "--font-public" })
const serif = Newsreader({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-newsreader" })
const garamond = EB_Garamond({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-garamond" })
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex" })

export const metadata: Metadata = {
  title: "HarrierStone",
  description: "Decide whether an AI investment worked.",
}

export const dynamic = "force-dynamic"

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [access, workspace] = await Promise.all([currentAccess(), getWorkspace()])
  const viewer = access.viewer
  const guest = viewer?.kind === "guest"
  // On the Sample company every control shows and the server answers with the read-only notice, so demos look complete.
  const capabilities = access.sample ? CAPABILITIES : capabilitiesOf(access.role)
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className={`${sans.variable} ${serif.variable} ${garamond.variable} ${mono.variable}`}>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:px-3 focus:py-2">
          Skip to content
        </a>
        <ViewerProvider guest={guest} capabilities={capabilities}>
          <CornerNav />
          <Shell
            company={workspace.company}
            sample={workspace.sample}
            viewer={
              viewer?.kind === "member"
                ? { kind: "member", email: viewer.email, admin: viewer.admin }
                : viewer?.kind === "guest"
                  ? { kind: "guest", name: viewer.name ?? null }
                  : null
            }
            companies={access.companies.map(({ id, name }) => ({ id, name }))}
            companyId={access.companyId}
            role={access.role}
            paused={access.paused}
          />
          <main id="main" className="app-main">{children}</main>
          <KestrelDock
            configured={Boolean(process.env.OPENAI_API_KEY)}
            tokensUsed={workspace.kestrelTokensUsed}
            tokenCap={access.sample ? GUEST_KESTREL_CAP : kestrelTokenCap()}
          />
        </ViewerProvider>
      </body>
    </html>
  )
}

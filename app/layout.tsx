import type { Metadata } from "next"
import { EB_Garamond, IBM_Plex_Mono, Newsreader, Public_Sans } from "next/font/google"
import { CornerNav } from "@/components/corner-nav"
import { KestrelDock } from "@/components/kestrel-panel"
import { Shell } from "@/components/shell"
import { ViewerProvider } from "@/components/viewer"
import { GUEST_KESTREL_CAP, kestrelTokenCap } from "@/lib/kestrel"
import { currentSession } from "@/lib/session"
import { getWorkspace } from "@/lib/store"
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
  const session = await currentSession()
  const workspace = await getWorkspace()
  const guest = session?.role === "guest"
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className={`${sans.variable} ${serif.variable} ${garamond.variable} ${mono.variable}`}>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:px-3 focus:py-2">
          Skip to content
        </a>
        <ViewerProvider guest={guest}>
          <CornerNav />
          <Shell company={workspace.company} sample={workspace.sample} session={session} />
          <main id="main" className="app-main">{children}</main>
          <KestrelDock
            configured={Boolean(process.env.OPENAI_API_KEY)}
            tokensUsed={workspace.kestrelTokensUsed}
            tokenCap={guest ? GUEST_KESTREL_CAP : kestrelTokenCap()}
          />
        </ViewerProvider>
      </body>
    </html>
  )
}

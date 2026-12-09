import type { Metadata } from "next"
import Link from "next/link"
import { HeroChart, HomeIcon, type HomeIconName } from "@/components/home-art"
import { HomeChrome } from "@/components/home-chrome"
import { HomeDemo } from "@/components/home-demo"
import { HomeJoin } from "@/components/home-join"
import { Reveal } from "@/components/reveal"
import { SiteFooter } from "@/components/site-footer"

export const metadata: Metadata = {
  title: "HarrierStone",
  description: "Measure what your AI rollout actually changed.",
}

type Column = { icon: HomeIconName; label?: string; title: string; text: string }

const QUESTIONS: Column[] = [
  { icon: "accomplish", title: "What did it accomplish?", text: "The change in the work metric you already manage by." },
  { icon: "cash", title: "What is the ROI?", text: "That change in dollars, set against what the rollout cost." },
  { icon: "roi", title: "How much value did the tool provide?", text: "The cost of each unit of work, before and after the tool." },
]

const TECHNOLOGY: Column[] = [
  {
    icon: "model",
    label: "The model",
    title: "The Quarry model",
    text: "Our own measurement model, drawing on decades of industrial-organizational psychology, links use, work and value in one chain.",
  },
  {
    icon: "platform",
    label: "The platform",
    title: "Everything on one canvas",
    text: "Design, run and read every study in one place, next to your AI portfolio.",
  },
  {
    icon: "assistant",
    label: "The assistant",
    title: "Kestrel",
    text: "Describe your rollout in one sentence and Kestrel drafts the study.",
  },
  {
    icon: "ontology",
    label: "The ontology",
    title: "One of a kind",
    text: "Built by our co-founder, it maps every job title to the tasks behind it across the U.S. and European occupation databases (O*NET and ESCO).",
  },
]

const STUDY: Column[] = [
  { icon: "before", label: "Before", title: "Baseline on day one", text: "Weeks already on record become the baseline." },
  { icon: "during", label: "During", title: "Watch it run", text: "Use, outcomes and check-ins arrive every week." },
  { icon: "readout", label: "Readout", title: "The change, the range, the cost", text: "One report, with a workbook that repeats every number." },
]

export default function LandingPage() {
  return (
    <div className="marketing home">
      <HomeChrome />
      <section className="home-band home-hero" data-theme="dark">
        <div className="market-inner">
          <h1 className="home-h1">AI Adoption Made Easy.</h1>
          <p className="home-sub">Measure what your AI rollout actually changed.</p>
          <Actions explore />
        </div>
        <div className="home-hero-chart">
          <HeroChart />
        </div>
      </section>
      <HomeJoin from="dark" to="light" />

      <section className="home-section" data-theme="light">
        <div className="market-inner">
          <Reveal>
            <h2 className="home-h2">The enterprise AI is in. What has it actually accomplished for the business?</h2>
            <Columns items={QUESTIONS} />
          </Reveal>
        </div>
      </section>

      <section className="home-section" id="platform" data-theme="light">
        <div className="home-demo-inner">
          <HomeDemo />
        </div>
      </section>
      <HomeJoin from="light" to="dark" />

      <section className="home-band" data-theme="dark">
        <div className="market-inner">
          <Reveal>
            <h2 className="home-h2">Our very own technology. Built on people research.</h2>
            <Columns items={TECHNOLOGY} />
          </Reveal>
        </div>
      </section>
      <HomeJoin from="dark" to="light" />

      <section className="home-section" data-theme="light">
        <div className="market-inner">
          <Reveal>
            <h2 className="home-h2">A study, start to finish.</h2>
            <Columns items={STUDY} />
          </Reveal>
        </div>
      </section>
      <HomeJoin from="light" to="dark" />

      <section className="home-band home-finale" data-theme="dark">
        <div className="market-inner home-close">
          <Reveal>
            <p className="home-figure">56%</p>
            <p className="home-stat">of CEOs reported neither higher revenue nor lower costs from AI over the prior year.</p>
            <p className="home-source">PwC Global CEO Survey, January 2026</p>
            <Link href="/research" className="market-more">
              The research
            </Link>
          </Reveal>
          <Reveal>
            <h2 className="home-h2">Justify your AI renewals.</h2>
            <Actions />
          </Reveal>
        </div>
        <SiteFooter />
      </section>
    </div>
  )
}

function Actions({ explore = false }: { explore?: boolean }) {
  return (
    <div className="market-actions">
      <Link href="/contact" className="market-link">
        Book a demo
      </Link>
      {explore ? (
        <a href="#platform" className="market-link">
          Explore our platform
        </a>
      ) : (
        <Link href="/contact" className="market-link">
          Talk with us
        </Link>
      )}
    </div>
  )
}

function Columns({ items }: { items: Column[] }) {
  return (
    <div className="home-cols" data-count={items.length}>
      {items.map((item) => (
        <article key={item.title}>
          <HomeIcon name={item.icon} />
          {item.label && <p className="home-label">{item.label}</p>}
          <h3>{item.title}</h3>
          <p>{item.text}</p>
        </article>
      ))}
    </div>
  )
}

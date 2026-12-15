"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

const CLIPS = [
  {
    label: "Describe",
    src: "/demo/01_one_sentence_to_canvas.mp4",
    poster: "/demo/01_one_sentence_to_canvas_poster.jpg",
  },
  {
    label: "Build",
    src: "/demo/02_drag_onto_canvas.mp4",
    poster: "/demo/02_drag_onto_canvas_poster.jpg",
  },
  {
    label: "Watch it run",
    src: "/demo/03_live_canvas.mp4",
    poster: "/demo/03_live_canvas_poster.jpg",
  },
  {
    label: "Read the result",
    src: "/demo/04_report.mp4",
    poster: "/demo/04_report_poster.jpg",
  },
  {
    label: "Plan renewals",
    src: "/demo/05_portfolio_baseline.mp4",
    poster: "/demo/05_portfolio_baseline_poster.jpg",
  },
] as const

export function HomeDemo() {
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const barRef = useRef<HTMLSpanElement>(null)
  const visibleRef = useRef(false)
  const reducedRef = useRef(false)
  const [index, setIndex] = useState(0)
  const [live, setLive] = useState(false)
  const [paused, setPaused] = useState(true)
  const [reduced, setReduced] = useState(false)
  const clip = CLIPS[index]

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const scroller = document.querySelector(".app-main")
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const applyMotion = () => {
      reducedRef.current = motion.matches
      setReduced(motion.matches)
      if (motion.matches) videoRef.current?.pause()
    }
    applyMotion()
    motion.addEventListener("change", applyMotion)

    const observer = new IntersectionObserver(
      ([entry]) => {
        const onScreen = Boolean(entry?.isIntersecting)
        visibleRef.current = onScreen
        const video = videoRef.current
        if (!video) return
        if (onScreen && !reducedRef.current) void video.play().catch(() => {})
        else video.pause()
      },
      { root: scroller instanceof Element ? scroller : null, threshold: 0.35 },
    )
    observer.observe(root)
    return () => {
      observer.disconnect()
      motion.removeEventListener("change", applyMotion)
    }
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    setLive(false)
    if (barRef.current) barRef.current.style.transform = "scaleX(0)"
    video.pause()
    video.load()
    if (visibleRef.current && !reducedRef.current) void video.play().catch(() => {})
  }, [index])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let frame = 0
    const paint = () => {
      const bar = barRef.current
      if (!bar) return
      const ratio = video.duration ? video.currentTime / video.duration : 0
      bar.style.transform = `scaleX(${Number.isFinite(ratio) ? Math.min(1, ratio) : 0})`
    }
    const tick = () => {
      paint()
      frame = requestAnimationFrame(tick)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      paint()
    }
    video.addEventListener("playing", start)
    video.addEventListener("pause", stop)
    if (!video.paused) start()
    return () => {
      stop()
      video.removeEventListener("playing", start)
      video.removeEventListener("pause", stop)
    }
  }, [index])

  useEffect(() => {
    const tab = rootRef.current?.querySelectorAll<HTMLButtonElement>(".home-demo-tab")[index]
    const row = tab?.parentElement
    if (!tab || !row || row.scrollWidth <= row.clientWidth) return
    const left = tab.offsetLeft - (row.clientWidth - tab.clientWidth) / 2
    row.scrollTo({ left: Math.max(0, left), behavior: "auto" })
  }, [index])

  function choose(next: number) {
    if (next === index) {
      const video = videoRef.current
      if (!video) return
      setLive(false)
      video.pause()
      video.load()
      if (barRef.current) barRef.current.style.transform = "scaleX(0)"
      if (visibleRef.current && !reducedRef.current) void video.play().catch(() => {})
      return
    }
    setIndex(next)
  }

  return (
    <div ref={rootRef} className="home-demo">
      <h2 className="home-h2">See it work.</h2>
      <div className="home-demo-frame">
        <video
          ref={videoRef}
          src={clip.src}
          poster={clip.poster}
          muted
          playsInline
          preload={index === 0 ? "metadata" : "none"}
          disablePictureInPicture
          controlsList="nodownload nofullscreen noremoteplayback"
          aria-label={clip.label}
          onPlaying={() => {
            setLive(true)
            setPaused(false)
          }}
          onPause={() => setPaused(true)}
          onEnded={() => setIndex((current) => (current + 1) % CLIPS.length)}
        />
        {(!live || (reduced && paused)) && <img src={clip.poster} alt="" />}
        {reduced && paused && (
          <button type="button" className="home-demo-play" onClick={() => void videoRef.current?.play()} aria-label="Play">
            <svg viewBox="0 0 12 14" aria-hidden="true">
              <path d="M1 1.2v11.6L11 7 1 1.2Z" />
            </svg>
          </button>
        )}
      </div>
      <div className="home-demo-tabs" role="tablist" aria-label="Sample data">
        {CLIPS.map((item, i) => (
          <button
            key={item.src}
            type="button"
            role="tab"
            aria-selected={i === index}
            className="home-demo-tab"
            onClick={() => choose(i)}
          >
            {item.label}
            {i === index && <span ref={barRef} />}
          </button>
        ))}
      </div>
      <div className="home-demo-actions">
        <Link href="/contact" className="market-link">
          Book a demo
        </Link>
      </div>
    </div>
  )
}

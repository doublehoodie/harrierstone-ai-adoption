const COMPARISON =
  "M40 230 L85 239 L130 239 L174 231 L219 226 L264 224 L309 229 L354 231 L398 241 L443 242 L488 243 L533 237 L578 227 L622 231 L667 235 L712 244 L757 245 L802 237 L846 238 L891 232 L936 235 L981 244 L1026 243 L1070 247 L1115 246 L1160 244"
const ROLLOUT =
  "M40 221 L85 229 L130 232 L174 225 L219 220 L264 215 L309 226 L354 223 L398 239 L443 235 L488 234 L533 230 L578 218 L622 201 L667 175 L712 154 L757 123 L802 117 L846 121 L891 117 L936 117 L981 130 L1026 128 L1070 136 L1115 128 L1160 123"
const GAP =
  "578,218 622,201 667,175 712,154 757,123 802,117 846,121 891,117 936,117 981,130 1026,128 1070,136 1115,128 1160,123 1160,244 1115,246 1070,247 1026,243 981,244 936,235 891,232 846,238 802,237 757,245 712,244 667,235 622,231 578,227"

/** Dotted is the comparison, solid is the rollout, vertical dots are go-live. */
export function HeroChart() {
  return (
    <svg className="hero-chart" viewBox="0 0 1200 340" aria-hidden focusable="false">
      <defs>
        <mask id="hero-comparison-reveal" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="340">
          <path className="hero-draw" d={COMPARISON} pathLength={1400} fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" />
        </mask>
      </defs>
      <g className="hero-frame">
        <line x1="40" x2="1160" y1="300" y2="300" stroke="#2a2a2a" strokeWidth="1" />
        <polygon className="hero-gap" points={GAP} fill="rgba(255,255,255,0.08)" />
        <line
          className="hero-golive"
          x1="600"
          x2="600"
          y1="56"
          y2="300"
          stroke="#a3a3a3"
          strokeWidth="2.5"
          strokeDasharray="0 9"
          strokeLinecap="round"
        />
        <path
          d={COMPARISON}
          mask="url(#hero-comparison-reveal)"
          fill="none"
          stroke="#8a8a8a"
          strokeWidth="3.5"
          strokeDasharray="0 10"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path className="hero-draw" d={ROLLOUT} pathLength={1400} fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

export type HomeIconName =
  | "accomplish"
  | "roi"
  | "cash"
  | "value"
  | "model"
  | "platform"
  | "assistant"
  | "ontology"
  | "before"
  | "during"
  | "readout"

/** Line icons, one dotted segment each. Color follows the text. */
export function HomeIcon({ name }: { name: HomeIconName }) {
  return (
    <svg
      className="home-icon"
      viewBox="0 0 48 48"
      width="48"
      height="48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  )
}

const dotted = { strokeDasharray: "0 5" }

const ICONS: Record<HomeIconName, React.ReactNode> = {
  accomplish: (
    <>
      <path d="M6 42 H42" />
      <path d="M6 33 H20" style={dotted} />
      <path d="M20 33 L28 27 L33 30 L42 14" />
      <path d="M36 14 H42 V20" />
    </>
  ),
  roi: (
    <>
      <path d="M24 8 V40" />
      <path d="M16 40 H32" />
      <path d="M9 17 L39 13" />
      <path d="M9 17 L5 28 H13 Z" />
      <path d="M39 13 L35 24 H43 Z" />
      <path d="M24 8 L9 17" style={dotted} />
    </>
  ),
  cash: (
    <>
      <rect x="5" y="15" width="38" height="20" rx="2" />
      <circle cx="24" cy="25" r="5" />
      <path d="M11 19 H17" />
      <path d="M31 31 H37" style={dotted} />
    </>
  ),
  value: (
    <>
      <path d="M6 42 H42" />
      <rect x="9" y="14" width="10" height="28" />
      <rect x="29" y="26" width="10" height="16" />
      <path d="M19 14 H39" style={dotted} />
    </>
  ),
  model: (
    <>
      <circle cx="9" cy="32" r="4" />
      <circle cx="24" cy="16" r="4" />
      <circle cx="39" cy="30" r="4" />
      <path d="M12 29 L21 19" style={dotted} />
      <path d="M27 19 L36 27" style={dotted} />
    </>
  ),
  platform: (
    <>
      <rect x="5" y="9" width="38" height="30" rx="3" />
      <path d="M5 16 H43" />
      <rect x="10" y="22" width="9" height="7" rx="1.5" />
      <rect x="29" y="28" width="9" height="7" rx="1.5" />
      <path d="M19 25.5 L29 31.5" style={dotted} />
    </>
  ),
  assistant: (
    <>
      <path d="M9 10 H39 A4 4 0 0 1 43 14 V30 A4 4 0 0 1 39 34 H21 L13 41 V34 H9 A4 4 0 0 1 5 30 V14 A4 4 0 0 1 9 10 Z" />
      <path d="M13 24 C18 16 27 15 35 19" />
      <path d="M13 28 H33" style={dotted} />
    </>
  ),
  ontology: (
    <>
      <circle cx="10" cy="24" r="4" />
      <circle cx="38" cy="11" r="3.5" />
      <circle cx="38" cy="24" r="3.5" />
      <circle cx="38" cy="37" r="3.5" />
      <path d="M14 22 L34.5 12.5" style={dotted} />
      <path d="M14 24 H34.5" style={dotted} />
      <path d="M14 26 L34.5 35.5" style={dotted} />
    </>
  ),
  before: (
    <>
      <path d="M5 32 H23" style={dotted} />
      <path d="M24 10 V40" />
      <path d="M24 32 L32 26 L36 28 L43 14" />
    </>
  ),
  during: (
    <>
      <path d="M4 26 H13" style={dotted} />
      <path d="M13 26 L18 14 L24 37 L29 20 L32 26 H44" />
    </>
  ),
  readout: (
    <>
      <path d="M12 5 H30 L38 13 V43 H12 Z" />
      <path d="M30 5 V13 H38" />
      <path d="M17 21 H33" />
      <path d="M17 27 H33" />
      <path d="M17 33 H28" style={dotted} />
    </>
  ),
}

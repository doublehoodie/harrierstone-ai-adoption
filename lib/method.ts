import type { SegmentId } from "./types"

/**
 * The analysis method's version. Raise it whenever a change could alter a published number or reading,
 * and add a line to the history in docs/METHOD.md. It is stored with every reading.
 */
export const METHOD_VERSION = "2.0"

/** Week-to-week resemblance is never assumed to be above this, so a short study still gets a range. */
export const MAX_RESEMBLANCE = 0.8

/** Fewer ways to split the teams than this, and the reshuffle check can't tell chance from change. */
export const MIN_SPLITS = 20
/** "Cleared the bar" is withheld when more than this share of splits show a change at least as large. */
export const MAX_SPLIT_SHARE = 0.1
/** Every split is tried up to this many. Above it, this many are drawn, always the same ones. */
export const MAX_SPLITS = 5000

/** Adoption segments are written rules on a team's average week. */
export const SEGMENT_RULES = {
  /** Under once per workday. */
  lightBelowSessions: 5,
  /** Twice per workday or more. */
  embeddedSessions: 10,
  embeddedBreadth: 0.5,
} as const

export function segmentOf(sessionsPerUser: number, breadth: number): SegmentId {
  if (sessionsPerUser < SEGMENT_RULES.lightBelowSessions) return "light"
  if (sessionsPerUser >= SEGMENT_RULES.embeddedSessions && breadth >= SEGMENT_RULES.embeddedBreadth) return "embedded"
  return "selective"
}

export const SEGMENT_RULE_LINES = [
  `Light: under ${SEGMENT_RULES.lightBelowSessions} sessions per active person in an average week.`,
  `Embedded: ${SEGMENT_RULES.embeddedSessions} or more sessions per active person, and at least ${SEGMENT_RULES.embeddedBreadth * 100}% of features or tasks used.`,
  "Selective: everything in between.",
]

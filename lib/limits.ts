import { choose } from "./estimate"
import { MIN_SPLITS } from "./method"
import type { Study } from "./types"

/** A limit of a study in plain words: one line to show, and the explanation behind it. */
export interface Limit {
  summary: string
  detail: string[]
}

/**
 * Set when there are too few ways to divide the teams for the reshuffle check, and null when there are enough.
 * Also null when nobody waits, because that has its own message.
 */
export function teamLimit(study: Study, stage: "setup" | "report", counted?: number): Limit | null {
  const inArm = (arm: "treatment" | "control") => study.teams.filter((team) => team.arm === arm && team.headcount >= study.privacyFloor).length
  const first = inArm("treatment")
  const waits = inArm("control")
  if (first === 0 || waits === 0) return null
  const ways = counted ?? choose(first + waits, first)
  if (ways >= MIN_SPLITS) return null
  return {
    summary: `With only ${first + waits} teams, we can't rule out that the result comes from which teams went first.`,
    detail: [
      "Teams change for reasons that have nothing to do with the tool: a new manager, a big project, a quiet month. If that happens to a team that goes first, it can look like the tool worked, or hide that it did.",
      `To check for that, we try the other ways the same teams could have been divided and see whether they show the same change. These teams can be divided only ${ways} ways. We need at least ${MIN_SPLITS} to tell.`,
      stage === "setup"
        ? "Adding teams fixes this. Three teams that get it first and three that wait is enough. You can still go live, and the report will say this check could not be made."
        : "Treat this reading with more care than one from a study with more teams.",
    ],
  }
}

/**
 * Shown under every range. Ranges are widened when weeks visibly resemble each other, so the ones that miss are
 * mostly those where a short study could not show it. A note on detected cases only would warn the wrong readers.
 */
export const RANGE_LIMIT: Limit = {
  summary: "How far to trust the range",
  detail: [
    "A 95% range should miss the true change 5 times in 100. In our simulations of studies lasting 8 to 24 weeks, it missed between 2 and 12 times in 100.",
    "The misses are most common when one week tends to look like the last, such as a busy stretch that lasts a month. The range is widened when the data shows this, but a short study can't always show it.",
    "Be more careful with a result that only just clears the bar.",
  ],
}

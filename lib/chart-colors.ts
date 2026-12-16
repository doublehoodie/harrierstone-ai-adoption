/**
 * Series colors for every product chart, in a fixed order checked for color-blind separation
 * (the dataviz skill's validated palette, slots 1 to 6). A series keeps its color by its place in its chart,
 * so selecting one never repaints the others. Values and labels stay in the text grays; a series that waits
 * is also dotted, so color is never the only difference.
 */
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"] as const

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length]
}

/** The study comparison: Gets it first and Waits. */
export const GETS_IT_FIRST_COLOR = SERIES_COLORS[0]
export const WAITS_COLOR = SERIES_COLORS[1]

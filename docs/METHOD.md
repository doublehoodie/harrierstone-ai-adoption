# The HarrierStone method

Version 2.0. Written for an independent statistics reviewer. Not yet reviewed.

Customers see this method as the Quarry model, with no version number. Each stored reading and recorded decision keeps the version it was made with. The code is in `lib/estimate.ts` (arithmetic), `lib/method.ts` (constants) and `lib/analysis.ts` (rules). Worked examples with the arithmetic written out are in `lib/known-answers.test.ts`.

## What a study answers

Did the main outcome change by more than the bar, among the teams that got the tool first, compared with teams that waited?

- The main outcome, the groups and the bar are fixed before go-live. The bar is the smallest change worth paying for, as a percent of where the first group started.
- Data is team totals by week. Nothing below a team is stored.
- The method describes a difference between groups. It does not prove the tool caused it.

## The estimate

1. **Week mean.** In each week and group, team values are averaged, weighted by the number of observations on each row. Rows and weeks below the minimum group size (5 unless the company raises it) are left out.
2. **Weekly gap.** The first group's mean minus the waiting group's mean, for weeks both groups have. Something that affects both groups equally in a week drops out.
3. **Change.** The average gap after go-live minus the average gap before. Weeks count equally. This is a difference in differences.

With no waiting group, the gap is the first group's own level. The change is shown, but the reading is always Can't tell yet.

## The 95% range

- Sample variance of the gap is taken separately before and after go-live.
- **Week-to-week resemblance (r)** is the sum of products of neighbouring deviations over the sum of squared deviations, pooled over both periods, plus 2/weeks for small-sample bias, kept between 0 and 0.8. Only weeks seven days apart are neighbours.
- The variance is multiplied by (1 + r) / (1 - r).
- Degrees of freedom use Welch's formula, divided by the same multiplier, at least 1.
- The t value comes from a short table, stepping down to the next lower row.

### How often the range is wrong

`scripts/method-simulation.py` simulates two groups with no real change, 40,000 times per row, with a weekly shock shared by both. A 95% range should leave out zero 5% of the time. "True resemblance" is the correlation between neighbouring weeks.

| Weeks before, after | True resemblance | Version 1 | Version 2.0 |
| --- | --- | --- | --- |
| 4, 4 | 0 | 1.1% | 2.3% |
| 4, 4 | 0.3 | 4.1% | 5.4% |
| 4, 4 | 0.6 | 10.9% | 9.4% |
| 8, 8 | 0 | 0.6% | 3.1% |
| 8, 8 | 0.3 | 4.2% | 7.0% |
| 8, 8 | 0.6 | 14.4% | 11.5% |
| 12, 12 | 0 | 0.7% | 3.6% |
| 12, 12 | 0.3 | 4.2% | 6.8% |
| 12, 12 | 0.6 | 16.1% | 10.4% |

Version 2.0 is closer to 5% at both ends. It is still too narrow when weeks strongly resemble each other, and no correction can fully fix that with this few weeks.

The misses come mostly from studies where the resemblance is real but the data does not show it. When the estimate of r is 0.5 or more the range is widened enough that it rarely misses. So the report does not flag high resemblance as a warning. It shows the same short note under every range, with the error rates above.

## The reading

Rules apply in this order.

| Reading | Rule |
| --- | --- |
| Not fairly tested | Use is known and below the use target, whatever the outcome did |
| Can't tell yet | Any withholding rule below applies, or the range covers the bar |
| Cleared the bar | The whole range is past the bar in the agreed direction |
| Below the bar | The whole range falls short of the bar |

Clearing the bar is stricter than leaving out zero, because the test is against the bar.

**What withholds a reading:** fewer than two shared weeks before or after; a group below the minimum size; no waiting group; groups or metrics changed after they were locked; groups locked after measurement data was in; groups already moving apart before go-live; a failed reshuffle check.

**Moving apart before go-live** is a rule of thumb, not a formal test. With four or more weeks, it applies when the gap drifted from the first week to the last by more than the estimated change, and by more than three times the leftover week-to-week spread.

**Before the planned end**, a reading carries the words "so far" and no color. It is computed the same way every week with no adjustment for repeated looks, so only the reading at the planned end should be relied on. Ending a study early makes the reading final, and the report says it ended early.

## The reshuffle check

The weekly range does not cover the choice of which teams went first. This check does. It recomputes the change for every way to split the same teams with the same number going first, and counts those at least as large in the same direction, the real split included. Above 5,000 ways, a fixed draw of 5,000 is used.

- With 20 or more ways, more than 10% at least as large withholds Cleared the bar.
- With fewer than 20 ways (for example two teams against two, which has six), the check cannot separate chance from change. The setup screens warn about this before the groups are locked, the report repeats it under the reading, and the reading is **not** withheld.
- It never affects Below the bar, where a change near zero is supposed to look ordinary.

This is a permutation test. Strictly it assumes teams could have been assigned either way, and in most companies they were chosen, not drawn at random.

## The smallest detectable change

The change a study would detect four times in five. It is the standard error expected from the spread and resemblance of the gap before go-live, with the planned or recorded weeks after, times the sum of the t values for 95% and 80%. Degrees of freedom come from the weeks before go-live only. If it is larger than the bar, the report says a change that small is unlikely to show. It does not withhold the reading.

## Adoption segments

Written rules on each team's average week after go-live. They describe use and never affect the reading.

- Light: under 5 sessions per active person (less than once per workday).
- Embedded: 10 or more sessions, and at least 50% of features or tasks used.
- Selective: everything in between.

The cut-offs are judgments, not findings. Tools count sessions differently, so compare teams within a tool, not across tools.

## Value

The change in the main outcome, times the agreed rate, the weekly volume and the weeks after go-live, compared with spend in the same weeks. The rate is an agreed assumption with a named source and owner. The range around the change is not carried into the dollar figure.

## Check-ins

Answers run from 1, strongly disagree, to 5, strongly agree. Group averages are weighted by replies and hidden below the minimum size. Questions 2 and 3 are worded negatively, so reports show 6 minus the average. Check-ins describe experience and do not enter the change or its range. Questions 7 and 8 feed the Manager support and Time to learn conditions.

| Questions | Source |
| --- | --- |
| 1, 3, 4, 6 | HarrierStone's own wording, not validated as a scale |
| 2 | Matthews, Pineault and Hong (2022), word for word |
| 5 | Davis (1989), one item from the perceived usefulness scale |
| 7, 8 | Adapted from the UTAUT items in Venkatesh, Morris, Davis and Davis (2003) |

Each construct is measured with one question, so its reliability cannot be estimated from a check-in.

## Questions for the reviewer

1. Is the resemblance correction acceptable for 4 to 12 weeks, given the simulated error rates?
2. Should studies with fewer than 20 ways to split the teams be withheld, and not only labelled?
3. Is 10% the right cut-off for the reshuffle check? With three teams against three, the smallest possible share is 5%.
4. Should the "so far" reading be adjusted for repeated looks, or not shown at all?
5. Should the check for groups moving apart be a formal test?
6. Should the dollar value carry a range?
7. Should a main outcome that is a share or a count be modelled differently from an average?

## History

| Version | Date | What changed |
| --- | --- | --- |
| 2.0 | December 18, 2026 | Range built from the weekly gap with a correction for week-to-week resemblance. Reshuffle check added. Detectable change no longer uses an adjustment for small groups. Readings before the planned end are marked "so far". Adoption segments use written rules in place of clustering |
| 1 | Before December 18, 2026 | Range built from four separate blocks of week means. Not stored with readings |

"""
How often does a 95% range leave out zero when nothing changed? The table in docs/METHOD.md comes from this.

Two groups with no real change, and a weekly shock shared by both. Each week resembles the one before it by r.
Version 1 is the range used before December 18, 2026. Version 2.0 mirrors fitWeeks in lib/estimate.ts.

    python3 scripts/method-simulation.py        (needs numpy)
"""
import numpy as np

RUNS = 40_000
T_TABLE = [(1, 12.71), (2, 4.3), (3, 3.18), (4, 2.78), (5, 2.57), (6, 2.45), (8, 2.31), (10, 2.23), (12, 2.18), (15, 2.13), (20, 2.09), (30, 2.04), (60, 2.0), (120, 1.98)]
rng = np.random.default_rng(7)


def t_value(df):
    out = np.full(df.shape, 12.71)
    for row, value in T_TABLE:
        out = np.where(df >= row, value, out)
    return out


def series(weeks, r):
    noise = rng.standard_normal((RUNS, weeks))
    out = np.empty((RUNS, weeks))
    out[:, 0] = noise[:, 0]
    for week in range(1, weeks):
        out[:, week] = r * out[:, week - 1] + np.sqrt(1 - r * r) * noise[:, week]
    return out


def variance(x):
    return x.var(axis=1, ddof=1)


def miss_rates(before, after, r):
    weeks = before + after
    shared = series(weeks, r)
    first = series(weeks, r) + shared
    waits = series(weeks, r) + shared
    gap = first - waits
    pre, post = gap[:, :before], gap[:, before:]
    change = post.mean(1) - pre.mean(1)

    se = np.sqrt(sum(variance(x) / x.shape[1] for x in (first[:, :before], first[:, before:], waits[:, :before], waits[:, before:])))
    version1 = np.mean(np.abs(change) > t_value(np.full(RUNS, 2 * weeks - 4.0)) * se)

    a, b = variance(pre) / before, variance(post) / after
    off_pre = pre - pre.mean(1, keepdims=True)
    off_post = post - post.mean(1, keepdims=True)
    products = (off_pre[:, 1:] * off_pre[:, :-1]).sum(1) + (off_post[:, 1:] * off_post[:, :-1]).sum(1)
    squares = (off_pre**2).sum(1) + (off_post**2).sum(1)
    resemblance = np.clip(products / squares + 2 / weeks, 0, 0.8)
    multiplier = (1 + resemblance) / (1 - resemblance)
    df = np.maximum(1, (a + b) ** 2 / (a * a / (before - 1) + b * b / (after - 1)) / multiplier)
    version2 = np.mean(np.abs(change) > t_value(df) * np.sqrt((a + b) * multiplier))
    return version1, version2


print("before  after  resemblance  version 1  version 2.0")
for before, after in ((4, 4), (8, 8), (12, 12)):
    for r in (0, 0.3, 0.6):
        one, two = miss_rates(before, after, r)
        print(f"{before:6}  {after:5}  {r:11}  {one:9.1%}  {two:11.1%}")

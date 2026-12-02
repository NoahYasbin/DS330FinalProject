"""
Turn the cleaned CSV into small JSON files for the website.

Run from the repo root:   python data/prepare.py

Uses only the Python standard library, so no installs are needed.

Outputs (all in data/):
  majors.json        per-major summary stats for every filter combination
  categories.json    the same stats per broad category
  breakeven.json     median break-even curve (years 0-10) per major and filter combination
  grads_sample.json  250 graduates per broad category for the beeswarm (column format)

Filter combinations: the site has three single-select filters
(institution tier, region, internship). Each can be "all" or one value, so
there are 6 x 5 x 3 = 90 combinations. Medians can't be combined across groups,
so we calculate every combination here instead of in the browser.
The key for a combination looks like "top_public|south|1" or "all|all|all".
"""

import argparse
import csv
import json
import sys
import random
import statistics
from itertools import product
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "college_major_roi_clean.csv"

LOAN_RATE = 0.0653          # 2024-25 federal Direct undergraduate rate (same as the notebook)
YEARS = 10                  # earnings only cover 10 years after graduation
SAMPLE_PER_CATEGORY = 250   # beeswarm dots per broad category (8 x 250 = 2,000)
RANDOM_SEED = 330           # fixed so the sample is the same every run

TIERS = ["ivy_elite", "top_public", "mid_tier", "regional", "for_profit"]
REGIONS = ["northeast", "midwest", "south", "west"]
INTERNSHIP = ["1", "0"]


def load_rows():
    """Read the CSV and convert the columns we need to numbers."""
    rows = []
    with open(SOURCE, newline="") as f:
        for r in csv.DictReader(f):
            rows.append({
                "major": r["major_name"],
                "category": r["broad_category"],
                "tier": r["institution_tier"],
                "region": r["region"],
                "internship": r["had_internship"],
                "net_cost": float(r["net_cost_usd"]),
                "debt": float(r["debt_usd"]),
                "annual_earnings": float(r["annual_earnings"]),
                "added_10yr": float(r["added_earnings_10yr_usd"]),
                "net_roi": float(r["net_roi_usd"]),
            })
    return rows


def monthly_payment(debt, rate=LOAN_RATE, years=YEARS):
    """Standard fixed payment that pays off `debt` in `years` years."""
    if debt <= 0:
        return 0.0
    r = rate / 12
    n = years * 12
    return debt * r / (1 - (1 + r) ** -n)


def breakeven_curve(row):
    """
    Cumulative money position of one graduate, years 0..10, WITHOUT hidden costs.

    Year 0: they have paid the part of the net price that loans didn't cover.
    Each year after: they gain their earnings premium over a high-school graduate
    (added 10-year earnings / 10) and pay 12 standard loan payments.

    Hidden costs are left out on purpose: they are the same for everyone in a
    major, so the browser can subtract them from the median curve exactly.
    """
    out_of_pocket = row["net_cost"] - row["debt"]
    yearly_gain = row["added_10yr"] / YEARS - 12 * monthly_payment(row["debt"])
    curve = [-out_of_pocket]
    for _ in range(YEARS):
        curve.append(curve[-1] + yearly_gain)
    return curve


def summarize(group):
    """Summary stats for a list of graduates (None if the group is empty)."""
    if not group:
        return None
    borrowers = [g["debt"] for g in group if g["debt"] > 0]
    return {
        "n": len(group),
        "pctBorrowed": round(100 * len(borrowers) / len(group), 1),
        # Debt median uses borrowers only, like the notebook: 38% of grads owe $0,
        # which would otherwise drag the median toward zero.
        "medDebt": round(statistics.median(borrowers)) if borrowers else 0,
        "medEarnings": round(statistics.median(g["annual_earnings"] for g in group)),
        "medRoi": round(statistics.median(g["net_roi"] for g in group)),
        # Base for the "your cost of college" input: the typical 4-year net price.
        "medNetCost": round(statistics.median(g["net_cost"] for g in group)),
        # Means (not medians) for the Sankey so the flows add up.
        "meanNetCost": round(statistics.fmean(g["net_cost"] for g in group)),
        "meanDebt": round(statistics.fmean(g["debt"] for g in group)),
    }


def median_curve(group):
    """Median of the per-graduate curves, taken separately at each year."""
    if not group:
        return None
    curves = [g["curve"] for g in group]
    return [round(statistics.median(c[t] for c in curves)) for t in range(YEARS + 1)]


def combo_keys():
    """All 90 filter combinations as (key, tier, region, internship)."""
    for tier, region, intern in product(["all"] + TIERS, ["all"] + REGIONS, ["all"] + INTERNSHIP):
        yield f"{tier}|{region}|{intern}", tier, region, intern


def matches(row, tier, region, intern):
    return ((tier == "all" or row["tier"] == tier)
            and (region == "all" or row["region"] == region)
            and (intern == "all" or row["internship"] == intern))


def check_values(rows):
    """Stop with a clear message if the CSV has a tier/region/internship value we don't know."""
    for column, allowed in [("tier", TIERS), ("region", REGIONS), ("internship", INTERNSHIP)]:
        unknown = {r[column] for r in rows} - set(allowed)
        if unknown:
            sys.exit(f"Unexpected {column} value(s) in the CSV: {sorted(unknown)}. "
                     f"Add them to the {column.upper()} list at the top of data/prepare.py.")


OUT_DIR = HERE   # changed by --out (the tests write to a temporary folder)


def write_json(name, obj):
    path = OUT_DIR / name
    with open(path, "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    print(f"  {name:20s} {path.stat().st_size / 1024:7.1f} KB")


def main():
    global OUT_DIR
    parser = argparse.ArgumentParser(description="Turn the cleaned CSV into JSON for the website.")
    parser.add_argument("--out", type=Path, default=HERE, help="folder for the JSON files (default: data/)")
    OUT_DIR = parser.parse_args().out
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    rows = load_rows()
    check_values(rows)
    for r in rows:
        r["curve"] = breakeven_curve(r)
    print(f"Read {len(rows):,} graduates from {SOURCE.name}")

    # Fixed display order: categories and majors by overall median net ROI (best first).
    # Keeping one order everywhere stops the charts from reshuffling when filters change.
    def overall_roi(key):
        groups = {}
        for r in rows:
            groups.setdefault(r[key], []).append(r["net_roi"])
        return sorted(groups, key=lambda k: -statistics.median(groups[k]))

    categories = overall_roi("category")
    major_category = {r["major"]: r["category"] for r in rows}
    majors = sorted(overall_roi("major"), key=lambda m: categories.index(major_category[m]))

    major_stats, cat_stats, curves = {}, {}, {}
    for key, tier, region, intern in combo_keys():
        subset = [r for r in rows if matches(r, tier, region, intern)]
        by_major = {m: [r for r in subset if r["major"] == m] for m in majors}
        major_stats[key] = {m: summarize(g) for m, g in by_major.items()}
        major_stats[key]["ALL"] = summarize(subset)   # used by the Sankey when no major is selected
        cat_stats[key] = {c: summarize([r for r in subset if r["category"] == c]) for c in categories}
        curves[key] = {m: median_curve(g) for m, g in by_major.items()}

    # Beeswarm sample: the same number of graduates from each broad category,
    # so small fields (e.g. Health) are as readable as big ones (Business).
    rng = random.Random(RANDOM_SEED)
    sample = []
    for c in categories:
        in_cat = [r for r in rows if r["category"] == c]
        sample += rng.sample(in_cat, min(SAMPLE_PER_CATEGORY, len(in_cat)))
    grads = {
        "majors": majors,
        "tiers": TIERS,
        "regions": REGIONS,
        # Column format: index i in every list is the same graduate.
        "major": [majors.index(r["major"]) for r in sample],
        "tier": [TIERS.index(r["tier"]) for r in sample],
        "region": [REGIONS.index(r["region"]) for r in sample],
        "internship": [int(r["internship"]) for r in sample],
        "netRoi": [round(r["net_roi"]) for r in sample],
        "netCost": [round(r["net_cost"]) for r in sample],   # lets the beeswarm swap in "your cost"
    }

    meta = {
        "majors": [{"name": m, "category": major_category[m]} for m in majors],
        "categories": categories,
        "tiers": TIERS,
        "regions": REGIONS,
        "loanRate": LOAN_RATE,
        "years": YEARS,
        "datasetHiddenCost4yr": 5000,   # flat value in the CSV for every graduate
    }

    print("Wrote:")
    write_json("majors.json", {**meta, "stats": major_stats})
    write_json("categories.json", {"categories": categories, "stats": cat_stats})
    write_json("breakeven.json", {"years": YEARS, "curves": curves})
    write_json("grads_sample.json", grads)


if __name__ == "__main__":
    main()

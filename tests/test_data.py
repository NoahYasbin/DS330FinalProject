"""
Checks for the data pipeline and the files the website depends on.

Run from the repo root:   python -m unittest discover tests

What it checks:
  - data/*.json exist, have the expected shape, and match what prepare.py would write now
    (fails if someone edits the CSV but forgets to re-run prepare.py)
  - the medians in majors.json / categories.json match the notebook's own outputs
    (roi_by_major.csv, roi_by_broad_category.csv), calculated separately with pandas
  - totals add up across every filter combination
  - the break-even curves follow from the CSV
  - js/config.js has a HIDDEN_COSTS entry for every major in the data
  - every file the page loads (scripts, styles, imports) exists
Uses only the standard library.
"""

import csv
import json
import re
import statistics
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def load(name):
    with open(DATA / name) as f:
        return json.load(f)


def read_csv(name):
    with open(ROOT / name, newline="") as f:
        return list(csv.DictReader(f))


class TestGeneratedJson(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.majors = load("majors.json")
        cls.categories = load("categories.json")
        cls.curves = load("breakeven.json")
        cls.grads = load("grads_sample.json")
        cls.names = [m["name"] for m in cls.majors["majors"]]

    def test_json_is_up_to_date_with_csv(self):
        """Re-run prepare.py into a temp folder: the output must equal the committed JSON."""
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([sys.executable, str(DATA / "prepare.py"), "--out", tmp],
                           check=True, capture_output=True)
            for name in ["majors.json", "categories.json", "breakeven.json", "grads_sample.json"]:
                fresh = (Path(tmp) / name).read_bytes()
                self.assertEqual(fresh, (DATA / name).read_bytes(),
                                 f"data/{name} is out of date: run python data/prepare.py")

    def test_shape(self):
        self.assertEqual(len(self.names), 19)
        self.assertEqual(len(set(self.names)), 19, "duplicate major names")
        self.assertEqual(len(self.majors["categories"]), 8)
        keys = self.majors["stats"].keys()
        self.assertEqual(len(keys), 6 * 5 * 3, "expected 90 filter combinations")
        self.assertEqual(set(keys), set(self.categories["stats"].keys()))
        self.assertEqual(set(keys), set(self.curves["curves"].keys()))
        for key in ["all|all|all", "all|all|1", "all|all|0"]:   # used by the takeaways
            self.assertIn(key, keys)

    def test_median_net_price_present(self):
        """The "your cost of college" input uses medNetCost as its starting value."""
        for key, stats in self.majors["stats"].items():
            for name, s in stats.items():
                if s:
                    self.assertGreater(s["medNetCost"], 0, f"{key} {name}")
        self.assertEqual(self.majors["stats"]["all|all|all"]["ALL"]["medNetCost"], 81000)

    def test_every_major_has_a_category_in_the_list(self):
        for m in self.majors["majors"]:
            self.assertIn(m["category"], self.majors["categories"])

    def test_totals_add_up_in_every_combination(self):
        for key, stats in self.majors["stats"].items():
            total = stats["ALL"]["n"] if stats["ALL"] else 0
            per_major = sum(stats[m]["n"] for m in self.names if stats[m])
            per_cat = sum(s["n"] for s in self.categories["stats"][key].values() if s)
            self.assertEqual(per_major, total, key)
            self.assertEqual(per_cat, total, key)
        self.assertEqual(self.majors["stats"]["all|all|all"]["ALL"]["n"], 30000)

    def test_tiers_partition_all_graduates(self):
        tiers = self.majors["tiers"]
        n = sum(self.majors["stats"][f"{t}|all|all"]["ALL"]["n"] for t in tiers)
        self.assertEqual(n, 30000)

    def test_curves_have_11_points_and_exist_when_stats_do(self):
        for key, by_major in self.curves["curves"].items():
            for m in self.names:
                stats = self.majors["stats"][key][m]
                curve = by_major[m]
                self.assertEqual(curve is None, stats is None, f"{key} {m}")
                if curve:
                    self.assertEqual(len(curve), 11, f"{key} {m}")

    def test_beeswarm_sample(self):
        g = self.grads
        n = len(g["major"])
        self.assertEqual(n, 2000)
        for col in ["tier", "region", "internship", "netRoi", "netCost"]:
            self.assertEqual(len(g[col]), n, col)
        self.assertEqual(g["majors"], self.names, "sample major order must match majors.json")
        self.assertTrue(all(0 <= i < len(g["majors"]) for i in g["major"]))
        self.assertTrue(all(0 <= i < len(g["tiers"]) for i in g["tier"]))


class TestAgainstNotebookOutputs(unittest.TestCase):
    """The notebook calculated these with pandas. Our standard-library numbers must agree."""

    @classmethod
    def setUpClass(cls):
        cls.majors = load("majors.json")["stats"]["all|all|all"]
        cls.categories = load("categories.json")["stats"]["all|all|all"]

    def compare(self, ours, theirs, label):
        self.assertEqual(ours["n"], round(float(theirs["graduates"])), label)
        self.assertAlmostEqual(ours["medDebt"], float(theirs["median_debt_borrowers"]), delta=1, msg=label)
        self.assertAlmostEqual(ours["medEarnings"], float(theirs["median_annual_earnings"]), delta=1, msg=label)
        self.assertAlmostEqual(ours["medRoi"], float(theirs["median_net_roi_usd"]), delta=1, msg=label)
        self.assertAlmostEqual(ours["pctBorrowed"], float(theirs["pct_borrowed"]), delta=0.1, msg=label)

    def test_majors_match_roi_by_major_csv(self):
        rows = read_csv("roi_by_major.csv")
        self.assertEqual(len(rows), 19)
        for r in rows:
            self.compare(self.majors[r["major_name"]], r, r["major_name"])

    def test_categories_match_roi_by_broad_category_csv(self):
        rows = read_csv("roi_by_broad_category.csv")
        self.assertEqual(len(rows), 8)
        for r in rows:
            self.compare(self.categories[r["broad_category"]], r, r["broad_category"])


class TestBreakevenMath(unittest.TestCase):
    def test_year0_is_median_out_of_pocket(self):
        """Year 0 of each curve = −median(net price − debt) for that major."""
        rows = read_csv("college_major_roi_clean.csv")
        curves = load("breakeven.json")["curves"]["all|all|all"]
        for major in ["Nursing", "Fine Arts", "Computer Science"]:
            oop = [float(r["net_cost_usd"]) - float(r["debt_usd"]) for r in rows if r["major_name"] == major]
            self.assertAlmostEqual(curves[major][0], -statistics.median(oop), delta=1, msg=major)

    def test_loan_payment_pays_off_in_10_years(self):
        sys.path.insert(0, str(DATA))
        import prepare
        debt, r = 30000, prepare.LOAN_RATE / 12
        pay = prepare.monthly_payment(debt)
        balance = debt
        for _ in range(120):
            balance = balance * (1 + r) - pay
        self.assertAlmostEqual(balance, 0, delta=0.01)
        self.assertEqual(prepare.monthly_payment(0), 0)


class TestSiteFiles(unittest.TestCase):
    def test_config_has_hidden_costs_for_every_major(self):
        config = (ROOT / "js" / "config.js").read_text()
        block = re.search(r"HIDDEN_COSTS\s*=\s*\{(.*?)\n\};", config, re.S).group(1)
        in_config = set(re.findall(r'"([^"]+)":\s*\{', block))
        in_data = {m["name"] for m in load("majors.json")["majors"]}
        self.assertEqual(in_config - in_data, set(), "config.js has majors that aren't in the data (typo?)")
        self.assertEqual(in_data - in_config, set(), "config.js is missing majors (they'd get $0)")

    def test_every_local_file_the_page_loads_exists(self):
        html = (ROOT / "index.html").read_text()
        for ref in re.findall(r'(?:src|href)="([^"#:]+)"', html):
            self.assertTrue((ROOT / ref).exists(), f"index.html references missing {ref}")
        for js in (ROOT / "js").rglob("*.js"):
            for ref in re.findall(r'from\s+"(\.[^"]+)"', js.read_text()):
                self.assertTrue((js.parent / ref).resolve().exists(), f"{js.name} imports missing {ref}")
        main = (ROOT / "js" / "main.js").read_text()
        for ref in re.findall(r'd3\.json\("([^"]+)"\)', main):
            self.assertTrue((ROOT / ref).exists(), f"main.js loads missing {ref}")

    def test_cdn_versions_are_pinned(self):
        """Unpinned CDN links (d3@7 or no version) can change under us and break the site."""
        html = (ROOT / "index.html").read_text()
        for url in re.findall(r'src="(https://[^"]+)"', html):
            self.assertRegex(url, r"@\d+\.\d+\.\d+/", f"pin an exact version: {url}")


if __name__ == "__main__":
    unittest.main()

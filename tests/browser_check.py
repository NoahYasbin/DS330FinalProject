"""
Load the real website in headless Chrome and check that every chart rendered
correctly, for several views (default, a selected major, a selected field,
filters, custom costs, and a garbage URL).

Run from the repo root:   python tests/browser_check.py [--screenshots DIR]

Needs Google Chrome (or Chromium) and an internet connection (D3 loads from a CDN).
Starts its own local server, so nothing else needs to be running.
Set the CHROME environment variable if Chrome isn't found automatically.
"""

import argparse
import functools
import json
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CHROME_CANDIDATES = [
    os.environ.get("CHROME", ""),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    shutil.which("google-chrome") or "",
    shutil.which("google-chrome-stable") or "",
    shutil.which("chromium") or "",
    shutil.which("chromium-browser") or "",
]


class Page(HTMLParser):
    """Collects every element as (tag, attributes, text) so tests can query the rendered DOM."""

    def __init__(self, html):
        super().__init__()
        self.elements, self.stack = [], []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        el = {"tag": tag, "attrs": dict(attrs), "text": "", "parent": self.stack[-1] if self.stack else None}
        self.elements.append(el)
        # HTML void elements never get a closing tag. Everything else (including SVG
        # shapes, which Chrome writes as <path ...></path>) is closed in handle_endtag.
        if tag not in ("area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"):
            self.stack.append(el)

    def handle_endtag(self, tag):
        while self.stack:
            if self.stack.pop()["tag"] == tag:
                break

    def handle_data(self, data):
        for el in self.stack:
            el["text"] += data

    def find(self, tag=None, cls=None, id=None, inside=None, **attrs):
        """Elements matching all the given filters. `inside` limits the search to one element's descendants."""
        out = []
        for el in self.elements:
            if inside is not None and not self.is_inside(el, inside):
                continue
            a = el["attrs"]
            if tag and el["tag"] != tag:
                continue
            if cls and cls not in (a.get("class") or "").split():
                continue
            if id and a.get("id") != id:
                continue
            if any(a.get(k) != v for k, v in attrs.items()):
                continue
            out.append(el)
        return out

    @staticmethod
    def is_inside(el, ancestor):
        while el is not None:
            el = el["parent"]
            if el is ancestor:
                return True
        return False

    def one(self, **kw):
        found = self.find(**kw)
        where = {k: v for k, v in kw.items() if k != "inside"}
        assert len(found) == 1, f"expected 1 element matching {where}, found {len(found)}"
        return found[0]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):   # keep the test output clean
        pass


def start_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


def chrome_path():
    for c in CHROME_CANDIDATES:
        if c and Path(c).exists():
            return c
    sys.exit("Chrome not found. Set CHROME=/path/to/chrome and run again.")


def render(chrome, url, screenshot=None):
    """Return the DOM after the page's scripts have run (and optionally save a screenshot)."""
    with tempfile.TemporaryDirectory() as profile:
        base = [chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
                f"--user-data-dir={profile}", "--window-size=1440,4200", "--virtual-time-budget=10000"]
        if os.environ.get("CI"):
            base.append("--no-sandbox")   # GitHub's runners need this to start Chrome
        dom = subprocess.run(base + ["--dump-dom", url], capture_output=True, text=True, timeout=90).stdout
        if screenshot:
            subprocess.run(base + [f"--screenshot={screenshot}", url], capture_output=True, timeout=90)
    return Page(dom)


# ---- Checks shared by every view -----------------------------------------------------

def check_common(p):
    body = p.one(tag="body")["attrs"]
    assert body.get("data-status") == "ready", f"page didn't finish loading (status={body.get('data-status')})"
    assert not body.get("data-js-errors"), f"{body.get('data-js-errors')} JavaScript error(s) on the page"
    assert len(p.find(cls="takeaway")) == 4, "expected 4 takeaway cards"
    assert len(p.find(tag="path", cls="focusable")) == 27, "sunburst should have 8 field + 19 major arcs"
    labels = p.find(tag="text", cls="arc-label")
    assert any(float(l["attrs"].get("fill-opacity", 0)) == 1 for l in labels), "sunburst labels are invisible"
    assert len(p.find(tag="circle", r="2.6")) + len(p.find(tag="circle", r="3.6")) == 2000, "beeswarm dots"
    assert len(p.find(cls="panel")) == 19, "expected 19 break-even panels"
    assert len(p.find(tag="g", cls="node")) == 6, "expected 6 Sankey nodes"
    assert len(p.find(tag="tr", tabindex="0")) == 19, "expected 19 table rows"
    for panel in p.find(cls="panel"):
        label = p.one(cls="be-label", inside=panel)
        assert label["text"].strip(), "a break-even panel has an empty label"
        assert p.one(tag="path", cls="curve", inside=panel)["attrs"].get("d"), "a break-even curve wasn't drawn"


def selected_panels(p):
    return sorted(e["text"] for e in p.find(cls="panel") if "selected" in e["attrs"]["class"].split())


def chip(p):
    el = p.one(id="selection-chip")
    return None if "hidden" in el["attrs"] else p.one(id="selection-name")["text"]


# ---- Views to test ---------------------------------------------------------------------

def view_default(p):
    assert chip(p) is None, "selection chip should be hidden when nothing is selected"
    assert p.one(id="sankey-subject")["text"] == "All majors"
    assert not selected_panels(p)
    assert "Engineering pays off fastest" in p.find(cls="takeaway")[0]["text"]
    assert p.one(id="net-price-base")["text"] == "Dataset median for all majors: $81,000"
    assert "hidden" in p.one(id="reset-net-price")["attrs"], "Reset should be hidden until a price is entered"


def view_major(p):
    assert chip(p) == "Nursing"
    assert p.one(id="sankey-subject")["text"] == "Nursing"
    assert len(selected_panels(p)) == 1 and "Nursing" in selected_panels(p)[0]
    assert len(p.find(tag="tr", cls="selected")) == 1


def view_field(p):
    assert chip(p) == "Engineering (all majors)"
    assert len(selected_panels(p)) == 4, "Engineering has 4 majors"
    assert p.one(cls="center-label")["text"] == "Engineering", "sunburst should zoom into the field"
    assert "Engineering" in p.one(id="sankey-subject")["text"]


def view_field_named_like_a_major(p):
    # "Business" is both a major and a field: field=Business must select all 5 Business majors.
    assert len(selected_panels(p)) == 5


def view_filters(p):
    # (A dumped DOM shows attributes, not a <select>'s current value, so check the effects instead.)
    assert p.one(id="cost-mode")["text"] == "Hidden costs excluded"
    # hidden=off: the dashed "without hidden costs" lines are hidden.
    assert all(e["attrs"].get("opacity") == "0" for e in p.find(tag="path", cls="curve-base"))
    # y=own: panels get different y-axes, so their tick labels differ.
    tick_sets = {tuple(t["text"] for t in p.find(tag="text", inside=panel) if "$" in t["text"])
                 for panel in p.find(cls="panel")}
    assert len(tick_sets) > 1, "y=own should give panels different y-axes"
    # Few graduates match these filters, so small-sample warnings should appear.
    assert any("⚠" in e["text"] for e in p.find(cls="be-label")), "expected n<30 warnings" 


def view_custom_costs(p):
    assert "$3,500" in p.one(id="cost-mode")["text"], p.one(id="cost-mode")["text"]


def view_custom_price(p):
    assert "$41,000 less than the all majors median ($81,000)" in p.one(id="net-price-base")["text"]
    sankey_labels = " ".join(e["text"] for e in p.find(tag="text", cls="node-label"))
    sankey_values = " ".join(e["text"] for e in p.find(tag="text", cls="node-value"))
    assert "Net price (your cost)" in sankey_labels
    assert "$40,000" in sankey_values, sankey_values
    assert "hidden" not in p.one(id="reset-net-price")["attrs"]
    # A lower price means less out of pocket, so no more majors fail to break even than by default (5).
    labels = {p.find(tag="span", inside=panel)[0]["text"]: p.one(cls="be-label", inside=panel)["text"]
              for panel in p.find(cls="panel")}
    assert sum("not" in t for t in labels.values()) <= 5, labels
    # Fine Arts starts at $0 here but sinks (loan payments > earnings gain): that's not breaking even.
    assert "not" in labels["Fine Arts"], labels["Fine Arts"]


def view_garbage_url(p):
    assert chip(p) is None, "invalid URL values must be ignored"
    assert "<script>" not in p.one(id="selection-name")["text"]


VIEWS = [
    ("default", "", view_default),
    ("major", "?major=Nursing", view_major),
    ("field", "?field=Engineering", view_field),
    ("field-business", "?field=Business", view_field_named_like_a_major),
    ("filters", "?tier=ivy_elite&region=west&internship=1&hidden=off&y=own", view_filters),
    ("custom-costs", "?books=1000&tech=2000&fees=500", view_custom_costs),
    ("custom-price", "?price=40000", view_custom_price),
    ("garbage-url", "?tier=hack&major=%3Cscript%3E&books=-5&y=sideways&price=abc", view_garbage_url),
]


def run_interactions(chrome, base_url):
    """Run tests/interaction.html (types into the controls like a person) and return the failure count."""
    page = render(chrome, base_url + "tests/interaction.html")
    out = page.one(id="results")
    if out["attrs"].get("data-done") != "true":
        print(f"  FAIL  interactions     didn't finish: {out['text'][:200]}")
        return 1
    failures = 0
    for r in json.loads(out["text"]):
        status = "PASS" if r["ok"] else "FAIL"
        detail = "" if r["ok"] else f"  (got: {r.get('detail')})"
        print(f"  {status}  typing: {r['name']}{detail}")
        failures += not r["ok"]
    return failures


def main():
    parser = argparse.ArgumentParser(description="Headless-Chrome check of the website.")
    parser.add_argument("--screenshots", type=Path, help="save a PNG of each view in this folder")
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)

    chrome = chrome_path()
    server, base_url = start_server()
    failures = 0
    try:
        for name, query, check in VIEWS:
            shot = str(args.screenshots / f"{name}.png") if args.screenshots else None
            page = render(chrome, base_url + query, shot)
            try:
                check_common(page)
                check(page)
                print(f"  PASS  {name:16s} {query}")
            except AssertionError as e:
                failures += 1
                print(f"  FAIL  {name:16s} {query}\n        {e}")
        print()
        interaction_failures = run_interactions(chrome, base_url)
    finally:
        server.shutdown()

    print(f"\n{len(VIEWS) - failures}/{len(VIEWS)} views passed, "
          f"{interaction_failures} interaction check(s) failed")
    failures += interaction_failures
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()

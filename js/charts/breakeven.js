// ---------------------------------------------------------------------------
// breakeven.js: one small panel per major showing the median cumulative
// money position for years 0-10 after graduation.
//
//   year 0      = −(net price − debt)          what was paid out of pocket
//   each year   + earnings gain over a high-school grad − 12 loan payments
//   hidden costs: subtracted from every year (they're paid up front, out of pocket)
//   your net price: shifts every year by the difference from the major's median price
//
// The curves without hidden costs come from data/breakeven.json. Hidden costs are
// the same for everyone in a major, so subtracting them here is exact.
// By default all panels share one y scale so they can be compared. The
// "own y-axis" option gives each panel its own scale instead.
// Under each label, a short note explains unusual cases (see noteFor).
// ---------------------------------------------------------------------------

import { NAVY } from "../config.js";
import {
  state, toggleMajor, toggleCategory, isHighlighted, hasSelection,
  hiddenCosts, majorStats, filterKey, fmtMoney, fmtShort, netPriceSavings, adjustedMedianRoi,
  statsHtml, showTooltip, hideTooltip,
} from "../state.js";

const W = 220, H = 120;
const M = { top: 8, right: 8, bottom: 20, left: 40 };

const x = d3.scaleLinear().domain([0, 10]).range([M.left, W - M.right]);
const newY = (domain) => d3.scaleLinear().domain(domain).range([H - M.bottom, M.top]).nice();

// Line and area generators for a given y scale. Areas above and below zero
// are shaded separately so gains and losses read at a glance.
const lineFor = (y) => d3.line().x((v, i) => x(i)).y((v) => y(v));
const areaPosFor = (y) => d3.area().x((v, i) => x(i)).y0(y(0)).y1((v) => y(Math.max(0, v)));
const areaNegFor = (y) => d3.area().x((v, i) => x(i)).y0(y(0)).y1((v) => y(Math.min(0, v)));

let panels;   // one entry per major: { name, category, div, svg, ... }
let firstDraw = true;   // draw instantly the first time, animate after that

export function init() {
  const container = d3.select("#breakeven");

  panels = state.data.majors.majors.map((m) => {
    const div = container.append("div")
      .attr("class", "panel")
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", `${m.name}: select`)
      .on("click", () => toggleMajor(m.name))
      .on("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleMajor(m.name);
        }
      })
      .on("mousemove", (event) => showTooltip(tooltipFor(m.name), event))
      .on("mouseleave", hideTooltip)
      .on("focus", function () { showTooltip(tooltipFor(m.name), this); })
      .on("blur", hideTooltip);

    const h3 = div.append("h3");
    h3.append("span").text(m.name);
    // Clicking the small field name selects the whole field instead of the major.
    h3.append("span").attr("class", "cat").attr("title", `Select all ${m.category} majors`)
      .text(m.category)
      .on("click", (event) => { event.stopPropagation(); toggleCategory(m.category); });
    const label = div.append("p").attr("class", "be-label");
    const note = div.append("p").attr("class", "be-note");

    const svg = div.append("svg").attr("viewBox", [0, 0, W, H]).attr("aria-hidden", true);
    const yAxis = svg.append("g").attr("class", "axis").attr("transform", `translate(${M.left},0)`);
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - M.bottom})`)
      .call(d3.axisBottom(x).ticks(5).tickSize(3).tickFormat((v) => (v === 0 ? "yr 0" : v)));
    const areaP = svg.append("path").attr("class", "area-pos");
    const areaN = svg.append("path").attr("class", "area-neg");
    const zero = svg.append("line").attr("class", "zero-line").attr("x1", M.left).attr("x2", W - M.right);
    const base = svg.append("path").attr("class", "curve-base");
    const curve = svg.append("path").attr("class", "curve");
    const cross = svg.append("circle").attr("class", "cross").attr("r", 4.5);

    return { ...m, div, label, note, yAxis, areaP, areaN, zero, base, curve, cross };
  });
}

/**
 * Curve without hidden costs for the current filters (from the JSON).
 * With "your cost of college" set, the whole curve moves up by what you save
 * (or down by what you pay extra) compared with the major's median net price.
 * Savings can't push out-of-pocket below $0: loans stay at the typical amount.
 */
function baseCurve(name) {
  const raw = state.data.curves.curves[filterKey()][name];
  if (!raw) return null;
  const outOfPocket = Math.max(0, -raw[0]);
  const savings = Math.min(netPriceSavings(majorStats(name)), outOfPocket);
  return savings === 0 ? raw : raw.map((v) => v + savings);
}

/** Curve with this major's current hidden costs subtracted (also used by the table). */
export function adjustedCurve(name) {
  const base = baseCurve(name);
  if (!base) return null;
  const h = hiddenCosts(name).total;
  return base.map((v) => v - h);
}

/**
 * The year (with decimals) from which the curve stays at or above zero.
 * null = still below zero at year 10, so not within the window.
 *
 * "Stays above" matters: a curve can start at $0 (nothing paid out of pocket) and
 * then sink because loan payments exceed the earnings gain. That isn't breaking even.
 * Uses straight-line interpolation between yearly points.
 */
export function breakEvenYear(curve) {
  const last = curve.length - 1;
  if (curve[last] < 0) return null;
  // The last year that's still below zero; the crossing is between it and the next year.
  let i = last;
  while (i >= 0 && curve[i] >= 0) i--;
  if (i < 0) return 0;   // never below zero
  return i + -curve[i] / (curve[i + 1] - curve[i]);
}

/**
 * A short explanation for curves that never reach zero, or "" if none is needed.
 * Rules (checked in order), so the notes stay right when filters or costs change:
 *   1. The curve goes down: loan payments are bigger than the yearly earnings gain.
 *   2. The median net ROI is positive but the curve stays below zero: loan interest
 *      (which net ROI ignores) is what keeps the graduate behind.
 *   3. Otherwise it's rising too slowly: project when it would cross if the
 *      year-10 trend continued in a straight line (a projection, not data).
 */
export function noteFor(name, curve) {
  if (!curve || breakEvenYear(curve) !== null) return "";
  const yearlyGain = curve[10] - curve[9];
  if (yearlyGain <= 0) return "Loan payments are bigger than the earnings gain, so the gap grows every year.";
  const roi = adjustedMedianRoi(majorStats(name), hiddenCosts(name).total);
  if (roi > 0) return `Median net ROI is positive (${fmtMoney(roi)}), but loan interest keeps it below zero.`;
  const projected = 10 + -curve[10] / yearlyGain;
  if (projected > 30) return "Gaining so slowly it would take decades to break even.";
  return `On pace for about year ${Math.round(projected)} if the trend continued.`;
}

function tooltipFor(name) {
  const c = adjustedCurve(name);
  if (!c) return statsHtml(name, null);
  const be = breakEvenYear(c);
  const note = noteFor(name, c);
  const stats = majorStats(name);
  const price = state.customNetPrice === null
    ? `${fmtMoney(stats.medNetCost)} (median)` : `${fmtMoney(state.customNetPrice)} (yours)`;
  const rows = `
    <tr><td>Net price used</td><td>${price}</td></tr>
    <tr><td>Paid out of pocket (yr 0)</td><td>${fmtMoney(-c[0])}</td></tr>
    <tr><td>Position after 10 years</td><td>${fmtMoney(c[10])}</td></tr>
    <tr><td>Breaks even</td><td>${be === null ? "not within 10 yrs" : `year ${be.toFixed(1)}`}</td></tr>
    ${note ? `<tr><td colspan="2" style="padding-top:4px;color:#C9CFDB">${note}</td></tr>` : ""}`;
  return statsHtml(name, stats, rows);
}

/** All the y values a panel draws (its curve, its dashed no-hidden-cost line, and 0). */
function valuesFor(name) {
  const c = adjustedCurve(name);
  return c ? [...c, ...baseCurve(name), 0] : [0];
}

export function update(s) {
  // Shared scale: one domain covering every panel. Own scale: each panel fits its own data.
  const shared = d3.extent(panels.flatMap((p) => valuesFor(p.name)));

  const t = d3.transition().duration(firstDraw ? 0 : 600);
  firstDraw = false;

  panels.forEach((p) => {
    const c = adjustedCurve(p.name);
    const lit = isHighlighted(p.name);   // the selected major, or a major in the selected field
    p.div.classed("selected", lit).classed("dimmed", hasSelection() && !lit);
    p.div.attr("aria-pressed", lit);

    const y = newY(s.independentY ? d3.extent(valuesFor(p.name)) : shared);
    p.yAxis.transition(t).call(d3.axisLeft(y).ticks(4).tickSize(3).tickFormat(fmtShort));
    p.zero.transition(t).attr("y1", y(0)).attr("y2", y(0));

    if (!c) {
      p.label.text("No graduates match these filters");
      p.note.text("");
      p.curve.attr("d", null); p.base.attr("d", null); p.areaP.attr("d", null); p.areaN.attr("d", null);
      p.cross.attr("opacity", 0);
      return;
    }

    p.curve.transition(t).attr("d", lineFor(y)(c));
    p.areaP.transition(t).attr("d", areaPosFor(y)(c));
    p.areaN.transition(t).attr("d", areaNegFor(y)(c));
    // The dashed "without hidden costs" line only shows when the toggle is on.
    p.base.transition(t).attr("d", lineFor(y)(baseCurve(p.name))).attr("opacity", s.hiddenOn ? 1 : 0);
    p.note.text(noteFor(p.name, c));

    const be = breakEvenYear(c);
    if (be === null) {
      p.label.html(`Does <strong>not</strong> break even within 10 years`);
      p.cross.transition(t).attr("opacity", 0);
    } else {
      p.label.html(`Breaks even in <strong>year ${be.toFixed(1)}</strong>`);
      p.cross.transition(t).attr("opacity", 1).attr("cx", x(be)).attr("cy", y(0));
    }
    const n = majorStats(p.name).n;
    if (n < 30) p.label.append("span").style("color", NAVY).text(` · n=${n} ⚠`);
  });
}

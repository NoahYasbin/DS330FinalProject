// ---------------------------------------------------------------------------
// state.js: the single shared app state, plus the helpers every chart uses.
//
// How linking works:
//   1. Something happens (a click, a slider move) -> it calls setState({...}).
//   2. setState merges the change and calls every subscribed function.
//   3. Each chart's update() re-reads the state and redraws what changed.
// No chart ever talks to another chart directly.
// ---------------------------------------------------------------------------

import { HIDDEN_COSTS, SLIDERS, SMALL_SAMPLE } from "./config.js";

export const state = {
  filters: { tier: "all", region: "all", internship: "all" },
  selectedMajor: null,      // a major name, or null
  selectedCategory: null,   // a broad category (field) name, or null. Only one of the two is set at a time.
  hiddenOn: true,           // the "include hidden costs" toggle
  customCosts: null,        // null = use HIDDEN_COSTS; otherwise {books, tech, fees} from the sliders
  customNetPrice: null,     // null = dataset net price per major; otherwise the user's own 4-year net price
  independentY: false,      // break-even panels: shared y-axis (false) or one per panel (true)
  data: null,               // filled in by main.js after the JSON loads
};

const listeners = [];

/** Register a function to run after every state change. It gets (state, changedKeys). */
export function subscribe(fn) {
  listeners.push(fn);
}

/** Merge `changes` into the state and notify every listener. */
export function setState(changes) {
  Object.assign(state, changes);
  const changedKeys = Object.keys(changes);
  listeners.forEach((fn) => fn(state, changedKeys));
}

/** Click a major: select it, or clear the selection if it was already selected. */
export function toggleMajor(name) {
  setState({ selectedMajor: state.selectedMajor === name ? null : name, selectedCategory: null });
}

/** Click a broad category (field): select all of its majors, or clear if already selected. */
export function toggleCategory(name) {
  setState({ selectedCategory: state.selectedCategory === name ? null : name, selectedMajor: null });
}

export function clearSelection() {
  setState({ selectedMajor: null, selectedCategory: null });
}

/** Is anything (a major or a field) selected? */
export function hasSelection() {
  return Boolean(state.selectedMajor || state.selectedCategory);
}

/**
 * Should this major be highlighted? True if it's the selected major, or if it
 * belongs to the selected field. Charts use this instead of checking the state themselves.
 */
export function isHighlighted(major) {
  if (state.selectedMajor) return state.selectedMajor === major;
  if (state.selectedCategory) return categoryOf(major) === state.selectedCategory;
  return false;
}

// ---- Reading the data for the current filters ------------------------------

/** Key used in the JSON files, e.g. "top_public|south|1". */
export function filterKey() {
  const f = state.filters;
  return `${f.tier}|${f.region}|${f.internship}`;
}

/** Stats for one major (or "ALL") under the current filters. */
export function majorStats(name) {
  return state.data.majors.stats[filterKey()][name];
}

export function categoryStats(name) {
  return state.data.categories.stats[filterKey()][name];
}

export function categoryOf(major) {
  return state.data.majors.majors.find((m) => m.name === major).category;
}

/** Debt-to-earnings ratio for a stats object (median borrower debt / median earnings). */
export function ratio(stats) {
  return stats && stats.medEarnings ? stats.medDebt / stats.medEarnings : null;
}

// ---- Hidden costs ----------------------------------------------------------

/**
 * The hidden costs that apply to a major right now, as {books, tech, fees, total}.
 * - toggle off      -> all zeros
 * - sliders touched -> the user's own numbers (same for every major)
 * - otherwise       -> the per-major values in config.js
 */
export function hiddenCosts(major) {
  if (!state.hiddenOn) return { books: 0, tech: 0, fees: 0, total: 0 };
  const c = state.customCosts || HIDDEN_COSTS[major] || missingHiddenCosts(major);
  return { ...c, total: c.books + c.tech + c.fees };
}

const warnedMajors = new Set();
/** A major in the data but not in config.js: warn once in the console and use $0. */
function missingHiddenCosts(major) {
  if (!warnedMajors.has(major)) {
    console.warn(`HIDDEN_COSTS in js/config.js has no entry for "${major}". Using $0.`);
    warnedMajors.add(major);
  }
  return { books: 0, tech: 0, fees: 0 };
}

/**
 * Graduate-weighted average hidden costs across several majors
 * (all majors by default, or only one field's majors). Used by the Sankey.
 */
export function averageHiddenCosts(category = null) {
  const totals = { books: 0, tech: 0, fees: 0 };
  let n = 0;
  state.data.majors.majors.forEach(({ name, category: field }) => {
    if (category && field !== category) return;
    const s = majorStats(name);
    if (!s) return;
    const c = hiddenCosts(name);
    totals.books += c.books * s.n;
    totals.tech += c.tech * s.n;
    totals.fees += c.fees * s.n;
    n += s.n;
  });
  if (n === 0) return { books: 0, tech: 0, fees: 0, total: 0 };
  const avg = { books: totals.books / n, tech: totals.tech / n, fees: totals.fees / n };
  return { ...avg, total: avg.books + avg.tech + avg.fees };
}

// ---- "Your cost of college" ---------------------------------------------------

/**
 * How much less (positive) or more (negative) the user pays than the typical graduate
 * in this group, using the group's median 4-year net price. 0 when no custom price is set.
 * Only the out-of-pocket part changes; loans stay at the group's typical amount.
 */
export function netPriceSavings(stats) {
  if (state.customNetPrice === null || !stats) return 0;
  return stats.medNetCost - state.customNetPrice;
}

/** Median net ROI for a group, with the user's net price and hidden costs applied. */
export function adjustedMedianRoi(stats, hidden) {
  return stats.medRoi + netPriceSavings(stats) - hidden;
}

/** Stats for whatever is selected (major, field, or all majors), plus a label for it. */
export function selectionStats() {
  if (state.selectedMajor) return { stats: majorStats(state.selectedMajor), label: state.selectedMajor };
  if (state.selectedCategory) return { stats: categoryStats(state.selectedCategory), label: state.selectedCategory };
  return { stats: majorStats("ALL"), label: "all majors" };
}

/** Default slider values, used by the "Reset" button. */
export function defaultSliderValues() {
  return Object.fromEntries(Object.entries(SLIDERS).map(([k, s]) => [k, s.start]));
}

// ---- Formatting ------------------------------------------------------------

const dollars = d3.format("$,.0f");
/** $12,345, or -$12,345 with a real minus sign. */
export function fmtMoney(v) {
  return v < 0 ? "−" + dollars(-v) : dollars(v);
}
/** Short version for axes: $120k, −$40k, $1.2M. */
export function fmtShort(v) {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `$${d3.format(".1~f")(a / 1e6)}M` : `$${d3.format(".0f")(a / 1000)}k`;
  return v < 0 ? "−" + s : s;
}

// ---- Shared tooltip --------------------------------------------------------

const tooltip = document.getElementById("tooltip");

/** Standard tooltip body for a major or category: median debt, median earnings, sample size. */
export function statsHtml(title, stats, extraRows = "") {
  if (!stats) return `<strong>${title}</strong><br>No graduates match these filters.`;
  const warn = stats.n < SMALL_SAMPLE
    ? `<div class="tt-warn">⚠ Small sample: medians are unreliable</div>` : "";
  return `
    <strong>${title}</strong>
    <table>
      <tr><td>Median debt (borrowers)</td><td>${fmtMoney(stats.medDebt)}</td></tr>
      <tr><td>Median annual earnings</td><td>${fmtMoney(stats.medEarnings)}</td></tr>
      <tr><td>Debt ÷ earnings</td><td>${ratio(stats)?.toFixed(2) ?? "–"}</td></tr>
      ${extraRows}
      <tr><td>Graduates (n)</td><td>${stats.n.toLocaleString()}</td></tr>
    </table>${warn}`;
}

/** Show the tooltip near a mouse event, or near an element (for keyboard focus). */
export function showTooltip(html, eventOrElement) {
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  let x, y;
  if (eventOrElement instanceof Event && "clientX" in eventOrElement) {
    x = eventOrElement.clientX;
    y = eventOrElement.clientY;
  } else {
    const box = eventOrElement.getBoundingClientRect();
    x = box.left + box.width / 2;
    y = box.top;
  }
  // Keep the box inside the window.
  const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
  const left = Math.min(x + 14, window.innerWidth - w - 8);
  const top = y + h + 20 > window.innerHeight ? y - h - 14 : y + 14;
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
}

export function hideTooltip() {
  tooltip.hidden = true;
}

/**
 * Make an SVG element act like a button: focusable with Tab, activated with
 * Enter/Space, and showing its tooltip on focus.
 */
export function makeKeyboardButton(selection, { label, onActivate, tooltipHtml }) {
  selection
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", label)
    .on("keydown", function (event, d) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onActivate(event, d);
      }
    })
    .on("focus", function (event, d) {
      if (tooltipHtml) showTooltip(tooltipHtml(d), this);
    })
    .on("blur", hideTooltip);
}

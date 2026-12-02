// ---------------------------------------------------------------------------
// beeswarm.js: one dot per sampled graduate.
//   y     = broad category (one band each)
//   x     = net ROI (minus hidden costs when the toggle is on)
//   color = institution tier
// Dots are placed with a force simulation so they don't overlap.
// ---------------------------------------------------------------------------

import { TIER_COLORS, TIER_LABELS, GOLD, NAVY } from "../config.js";
import {
  state, toggleMajor, toggleCategory, isHighlighted, hasSelection,
  hiddenCosts, majorStats, categoryStats, fmtMoney, fmtShort,
  statsHtml, showTooltip, hideTooltip, makeKeyboardButton,
} from "../state.js";

const WIDTH = 760;
const BAND = 64;                 // height of one category band
const MARGIN = { top: 26, right: 24, bottom: 34, left: 150 };
const R = 2.6;                   // dot radius

// Net ROI has a long right tail (up to $2.7M). Cap the axis so the bulk is readable;
// dots past the cap sit at the edge and their tooltip shows the real value.
const X_MIN = -350000, X_MAX = 1500000;

let svg, x, y, dotsGroup, bandLabels, grads, simulation;
let layoutTimer = null;

export function init() {
  const { categories } = state.data.majors;
  const g = state.data.grads;
  const height = MARGIN.top + BAND * categories.length + MARGIN.bottom;

  // Turn the column-format JSON into one object per graduate.
  grads = g.major.map((_, i) => {
    const major = g.majors[g.major[i]];
    return {
      major,
      category: state.data.majors.majors.find((m) => m.name === major).category,
      tier: g.tiers[g.tier[i]],
      region: g.regions[g.region[i]],
      internship: String(g.internship[i]),
      netRoi: g.netRoi[i],
      netCost: g.netCost[i],
    };
  });

  x = d3.scaleLinear().domain([X_MIN, X_MAX]).range([MARGIN.left, WIDTH - MARGIN.right]).clamp(true);
  y = d3.scaleBand().domain(categories).range([MARGIN.top, height - MARGIN.bottom]);

  svg = d3.select("#beeswarm").append("svg")
    .attr("viewBox", [0, 0, WIDTH, height])
    .attr("aria-label", "Beeswarm of net ROI per graduate by field, colored by institution tier");

  // Grid, zero line and axes.
  svg.append("g").attr("class", "gridline")
    .attr("transform", `translate(0,${height - MARGIN.bottom})`)
    .call(d3.axisBottom(x).ticks(8).tickSize(-(height - MARGIN.top - MARGIN.bottom)).tickFormat(""));
  svg.append("g").attr("class", "axis")
    .attr("transform", `translate(0,${height - MARGIN.bottom})`)
    .call(d3.axisBottom(x).ticks(8).tickFormat(fmtShort));
  svg.append("text").attr("class", "axis").attr("x", WIDTH - MARGIN.right).attr("y", height - 2)
    .attr("text-anchor", "end").style("font-size", "11px").attr("fill", "#5A6275")
    .text(`Net ROI over 10 years (values past ${fmtShort(X_MAX)} shown at the edge)`);
  svg.append("line").attr("class", "zero-line")
    .attr("x1", x(0)).attr("x2", x(0)).attr("y1", MARGIN.top - 8).attr("y2", height - MARGIN.bottom);
  svg.append("text").attr("x", x(0) + 4).attr("y", MARGIN.top - 12)
    .style("font-size", "11px").attr("fill", NAVY).text("break-even");

  // Category labels (click one to select that whole field) and light separators.
  const bands = svg.append("g");
  const categoryTooltip = (c) => statsHtml(`${c} (field)`, categoryStats(c));
  bandLabels = bands.selectAll("text").data(categories).join("text")
    .attr("class", "band-label focusable")
    .attr("x", MARGIN.left - 10).attr("y", (c) => y(c) + y.bandwidth() / 2).attr("dy", "0.35em")
    .attr("text-anchor", "end").text((c) => c)
    .style("cursor", "pointer")
    .on("click", (event, c) => toggleCategory(c))
    .on("mousemove", (event, c) => showTooltip(categoryTooltip(c), event))
    .on("mouseleave", hideTooltip);
  makeKeyboardButton(bandLabels, {
    label: (c) => `${c} field: select all its majors`,
    onActivate: (event, c) => toggleCategory(c),
    tooltipHtml: categoryTooltip,
  });
  bands.selectAll("line").data(categories.slice(1)).join("line")
    .attr("x1", 10).attr("x2", WIDTH - MARGIN.right)
    .attr("y1", (c) => y(c)).attr("y2", (c) => y(c)).attr("stroke", "#EEF0F4");

  dotsGroup = svg.append("g");

  // Start every dot on its target so the first layout settles quickly.
  grads.forEach((d) => {
    d.x = x(adjustedRoi(d));
    d.y = y(d.category) + y.bandwidth() / 2;
  });
  runLayout(300);
  drawDots();
  drawLegend();
}

/** Net ROI after subtracting this major's hidden costs (zero when the toggle is off). */
function adjustedRoi(d) {
  // With "your cost of college" set, swap this graduate's net price for yours.
  const priceDifference = state.customNetPrice === null ? 0 : d.netCost - state.customNetPrice;
  return d.netRoi + priceDifference - hiddenCosts(d.major).total;
}

/** Run the force simulation for a fixed number of ticks, without animating each tick. */
function runLayout(ticks) {
  if (!simulation) {
    simulation = d3.forceSimulation(grads)
      .force("x", d3.forceX((d) => x(adjustedRoi(d))).strength(0.9))
      .force("y", d3.forceY((d) => y(d.category) + y.bandwidth() / 2).strength(0.12))
      .force("collide", d3.forceCollide(R + 0.4))
      .stop();
  } else {
    simulation.force("x").x((d) => x(adjustedRoi(d)));   // targets changed (hidden costs)
  }
  simulation.alpha(1);
  for (let i = 0; i < ticks; i++) simulation.tick();
  // Keep dots inside their band even when a field is crowded.
  grads.forEach((d) => {
    const top = y(d.category) + 3, bottom = y(d.category) + y.bandwidth() - 3;
    d.y = Math.max(top, Math.min(bottom, d.y));
  });
}

function matchesFilters(d) {
  const f = state.filters;
  return (f.tier === "all" || d.tier === f.tier)
      && (f.region === "all" || d.region === f.region)
      && (f.internship === "all" || d.internship === f.internship);
}

function tooltipFor(d) {
  const hidden = hiddenCosts(d.major).total;
  const rows = `
    <tr><td>This graduate's net ROI</td><td>${fmtMoney(adjustedRoi(d))}</td></tr>
    ${hidden ? `<tr><td>(hidden costs subtracted)</td><td>${fmtMoney(hidden)}</td></tr>` : ""}
    <tr><td>Net price</td><td>${state.customNetPrice === null ? fmtMoney(d.netCost)
      : `${fmtMoney(state.customNetPrice)} (yours, was ${fmtMoney(d.netCost)})`}</td></tr>
    <tr><td>Institution tier</td><td>${TIER_LABELS[d.tier]}</td></tr>
    <tr><td colspan="2" style="padding-top:6px;color:#C9CFDB">Major medians (current filters):</td></tr>`;
  return statsHtml(d.major, majorStats(d.major), "").replace("<table>", `<table>${rows}`);
}

/** Draw or move the dots. `animate` = slide them to their new spots. */
function drawDots(animate = false) {
  const dots = dotsGroup.selectAll("circle")
    .data(grads)
    .join((enter) => enter.append("circle")
      .attr("r", R)
      .attr("cx", (d) => d.x).attr("cy", (d) => d.y)
      .attr("fill", (d) => TIER_COLORS[d.tier])
      .style("cursor", "pointer")
      .on("click", (event, d) => toggleMajor(d.major))
      .on("mousemove", (event, d) => showTooltip(tooltipFor(d), event))
      .on("mouseleave", hideTooltip));

  // Filtered-out dots fade. When a major or field is selected, its dots get a
  // gold ring and everything else fades a little so they stand out.
  const anySelected = hasSelection();
  dots
    .attr("pointer-events", (d) => (matchesFilters(d) ? "auto" : "none"))
    .attr("stroke", (d) => (isHighlighted(d.major) ? GOLD : "#fff"))
    .attr("stroke-width", (d) => (isHighlighted(d.major) ? 1.6 : 0.4))
    .attr("r", (d) => (isHighlighted(d.major) ? R + 1 : R))
    .style("opacity", (d) => {
      if (!matchesFilters(d)) return 0.07;
      if (anySelected) return isHighlighted(d.major) ? 1 : 0.25;
      return 0.9;
    });
  dots.filter((d) => isHighlighted(d.major)).raise();

  // The selected field's label gets a gold underline-style marker.
  bandLabels
    .classed("selected", (c) => c === state.selectedCategory)
    .attr("aria-pressed", (c) => c === state.selectedCategory);

  (animate ? dots.transition().duration(750) : dots)
    .attr("cx", (d) => d.x).attr("cy", (d) => d.y);
}

export function update(s, changed) {
  const costsChanged = ["hiddenOn", "customCosts", "customNetPrice"].some((k) => changed.includes(k));
  if (!costsChanged) {
    drawDots();   // only selection/filters changed: restyle, no re-layout
    return;
  }
  // Re-running the layout for 2,000 dots on every slider tick is wasteful,
  // so wait until the slider pauses for 150 ms.
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    runLayout(120);
    drawDots(true);
  }, changed.includes("hiddenOn") ? 0 : 150);
}

function drawLegend() {
  const legend = d3.select("#beeswarm-legend");
  legend.append("span").text("Institution tier:");
  state.data.majors.tiers.forEach((t) => {
    const key = legend.append("span").attr("class", "key");
    key.append("span").attr("class", "dot").style("background", TIER_COLORS[t]);
    key.append("span").text(TIER_LABELS[t]);
  });
}

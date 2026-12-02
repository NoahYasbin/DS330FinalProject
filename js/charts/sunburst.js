// ---------------------------------------------------------------------------
// sunburst.js: zoomable sunburst, broad category -> major.
//   size  = number of graduates (under the current filters)
//   color = median debt / median annual earnings (diverging around 1.0)
// Click a category to select it everywhere (and zoom in). Click the center to zoom out.
// Click a major to select it.
// Based on the classic D3 zoomable sunburst, extended so filter changes animate too.
// ---------------------------------------------------------------------------

import { RATIO_DOMAIN, GOLD } from "../config.js";
import {
  state, toggleMajor, toggleCategory, clearSelection, isHighlighted, categoryOf,
  majorStats, categoryStats, ratio,
  statsHtml, showTooltip, hideTooltip, makeKeyboardButton,
} from "../state.js";

const SIZE = 460;                 // the SVG is SIZE x SIZE, scaled to fit by CSS
const RINGS = 3;                  // center + category ring + major ring
const radius = SIZE / 2 / RINGS;  // width of one ring

// Teal (low ratio, good) -> light gray (1.0) -> brown (high ratio, bad).
export const ratioColor = d3.scaleDiverging()
  .domain(RATIO_DOMAIN)
  .interpolator((t) => d3.interpolateBrBG(1 - t))
  .clamp(true);

const arc = d3.arc()
  .startAngle((d) => d.x0)
  .endAngle((d) => d.x1)
  .padAngle((d) => Math.min((d.x1 - d.x0) / 2, 0.006))
  .padRadius(radius * 1.5)
  .innerRadius((d) => d.y0 * radius)
  .outerRadius((d) => Math.max(d.y0 * radius, d.y1 * radius - 1));

let svg, pathGroup, labelGroup, center, centerLabel, centerHint;
let focusId = "root";             // which node we're zoomed into
let current = new Map();          // id -> the arc's currently drawn angles/radii
let firstDraw = true;             // draw instantly the first time, animate after that

export function init() {
  svg = d3.select("#sunburst").append("svg")
    .attr("viewBox", [-SIZE / 2, -SIZE / 2, SIZE, SIZE])
    .attr("aria-label", "Sunburst of graduates by field and major, colored by debt-to-earnings ratio");

  pathGroup = svg.append("g");
  labelGroup = svg.append("g").attr("text-anchor", "middle");

  // The center circle zooms back out.
  center = svg.append("circle")
    .attr("r", radius)
    .attr("fill", "#fff")
    .style("cursor", "pointer")
    .on("click", zoomOut);
  makeKeyboardButton(center, { label: "Zoom out to all fields", onActivate: zoomOut });

  centerLabel = svg.append("text").attr("class", "center-label").attr("text-anchor", "middle").attr("dy", "-0.2em");
  centerHint = svg.append("text").attr("class", "center-hint").attr("text-anchor", "middle").attr("dy", "1.2em");

  drawLegend();
}

/** Build the hierarchy for the current filters and compute the partition layout. */
function buildRoot() {
  const { majors, categories } = state.data.majors;
  const tree = {
    name: "All fields",
    children: categories.map((c) => ({
      name: c,
      children: majors.filter((m) => m.category === c).map((m) => ({ name: m.name })),
    })),
  };
  // Keep the fixed order from prepare.py (no sorting), so arcs don't swap places on filter changes.
  const root = d3.hierarchy(tree).sum((d) => (d.children ? 0 : majorStats(d.name)?.n || 0));
  d3.partition().size([2 * Math.PI, root.height + 1])(root);

  root.each((d) => {
    d.id = d.depth === 0 ? "root" : d.depth === 1 ? d.data.name : `${d.parent.data.name}/${d.data.name}`;
    d.stats = d.depth === 1 ? categoryStats(d.data.name) : d.depth === 2 ? majorStats(d.data.name) : null;
  });
  return root;
}

/** Where every arc should be drawn, given which node is zoomed into. */
function targetFor(d, p) {
  return {
    x0: Math.max(0, Math.min(1, (d.x0 - p.x0) / (p.x1 - p.x0))) * 2 * Math.PI,
    x1: Math.max(0, Math.min(1, (d.x1 - p.x0) / (p.x1 - p.x0))) * 2 * Math.PI,
    y0: Math.max(0, d.y0 - p.depth),
    y1: Math.max(0, d.y1 - p.depth),
  };
}

const arcVisible = (d) => d.y1 <= RINGS && d.y0 >= 1 && d.x1 > d.x0;
const labelVisible = (d) => d.y1 <= RINGS && d.y0 >= 1 && (d.y1 - d.y0) * (d.x1 - d.x0) > 0.06;

function labelTransform(d) {
  const x = (((d.x0 + d.x1) / 2) * 180) / Math.PI;
  const y = ((d.y0 + d.y1) / 2) * radius;
  return `rotate(${x - 90}) translate(${y},0) rotate(${x < 180 ? 0 : 180})`;
}

/** Shorten a label so it fits inside its ring. */
function fitLabel(name) {
  const maxChars = Math.floor(radius / 6.2);
  return name.length > maxChars ? name.slice(0, maxChars - 1) + "…" : name;
}

function zoomTo(id) {
  focusId = id;
  update(state, ["zoom"]);
}

function zoomOut() {
  if (focusId === "root") return;
  // If the zoomed-in field is also the selection, clearing it zooms out too (see update).
  if (state.selectedCategory === focusId) clearSelection();
  else zoomTo("root");
}

function onArcClick(event, d) {
  if (d.depth === 1) toggleCategory(d.data.name);   // zooming follows the selection in update()
  else toggleMajor(d.data.name);
}

/**
 * Decide which node to zoom into after a selection change:
 * - a field was selected (here or in another chart) -> zoom into it
 * - the field selection was cleared                 -> zoom back out
 * - a major outside the zoomed field was selected   -> zoom out so it's visible
 */
function updateFocus(s, changed) {
  if (!changed.includes("selectedCategory") && !changed.includes("selectedMajor")) return;
  if (s.selectedCategory) focusId = s.selectedCategory;
  else if (s.selectedMajor) {
    if (focusId !== "root" && focusId !== categoryOf(s.selectedMajor)) focusId = "root";
  } else focusId = "root";
}

/** The arc that gets the gold outline: the selected major, or the selected field. */
function isSelectedArc(d, s) {
  return d.depth === 2 ? d.data.name === s.selectedMajor : d.data.name === s.selectedCategory;
}

function tooltipFor(d) {
  const label = d.depth === 1 ? `${d.data.name} (field)` : d.data.name;
  return statsHtml(label, d.stats, d.stats ? `<tr><td>Borrowed</td><td>${d.stats.pctBorrowed}%</td></tr>` : "");
}

export function update(s, changed) {
  // The sunburst doesn't use hidden costs, the sliders or the break-even y-axis setting.
  const ignored = ["hiddenOn", "customCosts", "customNetPrice", "independentY"];
  if (changed.length && changed.every((k) => ignored.includes(k))) return;

  updateFocus(s, changed);
  const root = buildRoot();
  const nodes = root.descendants().slice(1);
  const focus = root.descendants().find((d) => d.id === focusId) || root;

  // Start each arc from where it is now (or from its target if it's new).
  nodes.forEach((d) => {
    d.target = targetFor(d, focus);
    d.current = current.get(d.id) || d.target;
  });

  const t = svg.transition().duration(firstDraw ? 0 : 750);
  firstDraw = false;

  // ---- Arcs ----
  const paths = pathGroup.selectAll("path")
    .data(nodes, (d) => d.id)
    .join((enter) => {
      const p = enter.append("path").attr("class", "focusable")
        .on("click", onArcClick)
        .on("mousemove", (event, d) => showTooltip(tooltipFor(d), event))
        .on("mouseleave", hideTooltip);
      makeKeyboardButton(p, {
        label: (d) => d.depth === 1 ? `${d.data.name} field: select all its majors` : `${d.data.name}: select`,
        onActivate: onArcClick,
        tooltipHtml: tooltipFor,
      });
      return p;
    });

  paths
    .attr("fill", (d) => (d.stats ? ratioColor(ratio(d.stats)) : "#ddd"))
    .attr("stroke", (d) => (isSelectedArc(d, s) ? GOLD : "#fff"))
    .attr("stroke-width", (d) => (isSelectedArc(d, s) ? 4 : 1))
    .style("opacity", (d) => {
      if (!s.selectedMajor && !s.selectedCategory) return 1;
      if (d.depth === 2) return isHighlighted(d.data.name) ? 1 : 0.35;
      return d.children.some((c) => isHighlighted(c.data.name)) ? 1 : 0.35;
    })
    .attr("pointer-events", (d) => (arcVisible(d.target) ? "auto" : "none"))
    .attr("tabindex", (d) => (arcVisible(d.target) ? 0 : -1));

  // Bring the selected arc to the front so its gold outline isn't covered.
  paths.filter((d) => isSelectedArc(d, s)).raise();

  paths.transition(t)
    .tween("data", (d) => {
      const i = d3.interpolate(d.current, d.target);
      return (time) => (d.current = i(time));
    })
    .attrTween("d", (d) => () => (arcVisible(d.current) ? arc(d.current) : ""));

  // ---- Labels ----
  labelGroup.selectAll("text")
    .data(nodes, (d) => d.id)
    .join("text")
    .attr("class", "arc-label")
    .attr("dy", "0.35em")
    .text((d) => fitLabel(d.data.name))
    .transition(t)
    .attr("fill-opacity", (d) => +labelVisible(d.target))
    .attrTween("transform", (d) => () => labelTransform(d.current));

  // ---- Center text ----
  centerLabel.text(focus.depth === 0 ? "All fields" : fitLabel(focus.data.name));
  centerHint.text(focus.depth === 0 ? "click a field to select" : "click to zoom out");
  // When the zoomed-in field is the selection, the center circle shows it in gold.
  const centerSelected = focus.depth === 1 && s.selectedCategory === focus.data.name;
  center.attr("fill", centerSelected ? "#FFF2D9" : "#fff")
    .attr("stroke", centerSelected ? GOLD : "none").attr("stroke-width", 3);

  // Remember where everything ends up for the next transition.
  current = new Map(nodes.map((d) => [d.id, d.target]));
}

function drawLegend() {
  const w = 220, h = 10;
  const legend = d3.select("#sunburst-legend");
  legend.append("span").text("Debt ÷ earnings:");
  const svgL = legend.append("svg").attr("width", w + 20).attr("height", 30).attr("aria-hidden", true);
  const grad = svgL.append("defs").append("linearGradient").attr("id", "ratio-grad");
  d3.range(0, 1.01, 0.1).forEach((t) => {
    grad.append("stop").attr("offset", `${t * 100}%`)
      .attr("stop-color", ratioColor(RATIO_DOMAIN[0] + t * (RATIO_DOMAIN[2] - RATIO_DOMAIN[0])));
  });
  svgL.append("rect").attr("x", 10).attr("width", w).attr("height", h).attr("rx", 3).attr("fill", "url(#ratio-grad)");
  const x = d3.scaleLinear().domain([RATIO_DOMAIN[0], RATIO_DOMAIN[2]]).range([10, 10 + w]);
  svgL.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`)
    .call(d3.axisBottom(x).tickValues([0.5, 0.75, 1, 1.25, 1.5]).tickFormat((v) => (v === 1 ? "1.0×" : v + "×")).tickSize(4))
    .call((g) => g.select(".domain").remove());
  legend.append("span").html("lower is better · 1.0× = debt equals one year of pay");
}

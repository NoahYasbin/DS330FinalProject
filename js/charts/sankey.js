// ---------------------------------------------------------------------------
// sankey.js: average 4-year costs per graduate (left) -> how they're paid (right).
//
//   Left:  net price, books & supplies, laptop & tech, course & lab fees
//   Right: loans (average debt) and out of pocket (everything else)
//
// The data only tells us total debt, not which costs it paid for, so each cost
// is split in the same proportion: loan share = average debt / average total cost.
// Uses averages, not medians, so the flows add up.
// ---------------------------------------------------------------------------

import {
  state, majorStats, categoryStats, hiddenCosts, averageHiddenCosts, fmtMoney,
  showTooltip, hideTooltip,
} from "../state.js";

const W = 900, H = 330;
const M = { top: 10, right: 190, bottom: 10, left: 190 };   // room for labels on both sides

const NODES = [
  { id: "net",   name: "Net price (tuition, room & board)", color: "#14213D" },
  { id: "books", name: "Books & supplies",                  color: "#3E5C8A" },
  { id: "tech",  name: "Laptop & tech",                     color: "#6F8FBF" },
  { id: "fees",  name: "Course & lab fees",                 color: "#9DB5D9" },
  { id: "loans", name: "Loans",                             color: "#A6611A" },
  { id: "oop",   name: "Out of pocket",                     color: "#2E8B83" },
];
const COSTS = ["net", "books", "tech", "fees"];
const color = Object.fromEntries(NODES.map((n) => [n.id, n.color]));

const layout = d3.sankey()
  .nodeId((d) => d.id)
  .nodeWidth(18)
  .nodePadding(36)
  .nodeSort(null)          // keep the order above instead of re-sorting
  .linkSort(null)
  .extent([[M.left, M.top], [W - M.right, H - M.bottom]]);

let svg, linkGroup, nodeGroup;
let firstDraw = true;

export function init() {
  svg = d3.select("#sankey").append("svg")
    .attr("viewBox", [0, 0, W, H])
    .attr("aria-label", "Sankey diagram of college costs flowing to loans or out-of-pocket payment");
  linkGroup = svg.append("g");
  nodeGroup = svg.append("g");
}

/** Average costs and debt for the selected major, the selected field, or all majors (current filters). */
function currentAmounts() {
  let stats, hidden;
  if (state.selectedMajor) {
    stats = majorStats(state.selectedMajor);
    hidden = hiddenCosts(state.selectedMajor);
  } else if (state.selectedCategory) {
    stats = categoryStats(state.selectedCategory);
    hidden = averageHiddenCosts(state.selectedCategory);
  } else {
    stats = majorStats("ALL");
    hidden = averageHiddenCosts();
  }
  if (!stats) return null;
  // "Your cost of college" replaces the average net price when it's set.
  const net = state.customNetPrice ?? stats.meanNetCost;
  const costs = { net, books: hidden.books, tech: hidden.tech, fees: hidden.fees };
  const total = COSTS.reduce((sum, k) => sum + costs[k], 0);
  const loanShare = Math.min(1, stats.meanDebt / total);
  return { costs, total, loanShare, n: stats.n };
}

function buildGraph(a) {
  const links = [];
  COSTS.forEach((k) => {
    links.push({ source: k, target: "loans", value: a.costs[k] * a.loanShare });
    links.push({ source: k, target: "oop", value: a.costs[k] * (1 - a.loanShare) });
  });
  // d3-sankey changes the objects it gets, so pass fresh copies each time.
  return layout({ nodes: NODES.map((n) => ({ ...n })), links });
}

export function update(s) {
  d3.select("#sankey-subject").text(
    s.selectedMajor || (s.selectedCategory ? `${s.selectedCategory} (all majors in the field)` : "All majors"));
  const a = currentAmounts();
  if (!a) {
    linkGroup.selectAll("*").remove();
    nodeGroup.selectAll("*").remove();
    return;
  }
  const { nodes, links } = buildGraph(a);
  const t = svg.transition().duration(firstDraw ? 0 : 600);
  firstDraw = false;

  // ---- Links ----
  linkGroup.selectAll("path")
    .data(links, (d) => `${d.source.id}->${d.target.id}`)
    .join((enter) => enter.append("path")
      .attr("class", "link")
      .attr("stroke", (d) => color[d.source.id])
      .attr("d", d3.sankeyLinkHorizontal())
      .on("mousemove", (event, d) => showTooltip(
        `<strong>${d.source.name} → ${d.target.name}</strong><br>${fmtMoney(d.value)} per graduate (average)`, event))
      .on("mouseleave", hideTooltip))
    .transition(t)
    .attr("d", d3.sankeyLinkHorizontal())
    .attr("stroke-width", (d) => Math.max(0, d.width))
    .attr("opacity", (d) => (d.value > 0 ? 1 : 0));

  // ---- Nodes: a bar plus a name and dollar label ----
  const node = nodeGroup.selectAll("g.node")
    .data(nodes, (d) => d.id)
    .join((enter) => {
      const g = enter.append("g").attr("class", "node");
      g.append("rect").attr("fill", (d) => d.color);
      g.append("text").attr("class", "node-label");
      g.append("text").attr("class", "node-value");
      g.on("mousemove", (event, d) => showTooltip(nodeTooltip(d, a), event)).on("mouseleave", hideTooltip);
      return g;
    });

  node.select("rect").transition(t)
    .attr("x", (d) => d.x0).attr("y", (d) => d.y0)
    .attr("width", (d) => d.x1 - d.x0)
    .attr("height", (d) => Math.max(1, d.y1 - d.y0));

  // Left-column labels go to the left of the bar, right-column labels to the right.
  const isLeft = (d) => d.x0 < W / 2;
  node.select(".node-label")
    .attr("text-anchor", (d) => (isLeft(d) ? "end" : "start"))
    .text((d) => (d.id === "net" && s.customNetPrice !== null ? "Net price (your cost)" : d.name))
    .transition(t)
    .attr("x", (d) => (isLeft(d) ? d.x0 - 8 : d.x1 + 8))
    .attr("y", (d) => (d.y0 + d.y1) / 2 - 2);
  node.select(".node-value")
    .attr("text-anchor", (d) => (isLeft(d) ? "end" : "start"))
    .text((d) => `${fmtMoney(d.value)}  (${Math.round((100 * d.value) / a.total)}%)`)
    .transition(t)
    .attr("x", (d) => (isLeft(d) ? d.x0 - 8 : d.x1 + 8))
    .attr("y", (d) => (d.y0 + d.y1) / 2 + 13);

  // Re-bind the tooltip so it uses the latest amounts.
  node.on("mousemove", (event, d) => showTooltip(nodeTooltip(d, a), event));
}

function nodeTooltip(d, a) {
  return `<strong>${d.name}</strong><br>${fmtMoney(d.value)} per graduate (average)
    <br>${Math.round((100 * d.value) / a.total)}% of the ${fmtMoney(a.total)} total
    <br><span style="color:#C9CFDB">n = ${a.n.toLocaleString()} graduates</span>`;
}

// ---------------------------------------------------------------------------
// table.js: the same numbers as the charts, as a plain table. It gives keyboard
// and screen-reader users (and anyone who wants exact values) a non-visual view.
// ---------------------------------------------------------------------------

import { state, toggleMajor, isHighlighted, majorStats, hiddenCosts, ratio, fmtMoney, adjustedMedianRoi } from "../state.js";
import { breakEvenYear, adjustedCurve } from "./breakeven.js";

const COLUMNS = [
  "Major", "Field", "Graduates", "Median debt (borrowers)", "Median annual earnings",
  "Debt ÷ earnings", "Hidden costs", "Median net ROI", "Breaks even",
];

let tbody;

export function init() {
  const table = d3.select("#data-table");
  table.append("caption").attr("class", "sub").style("text-align", "left")
    .text("Click a row (or press Enter on it) to select that major.");
  table.append("thead").append("tr").selectAll("th").data(COLUMNS).join("th").attr("scope", "col").text((d) => d);
  tbody = table.append("tbody");
}

export function update(s) {
  const rows = state.data.majors.majors.map((m) => {
    const st = majorStats(m.name);
    const hidden = hiddenCosts(m.name).total;
    const curve = adjustedCurve(m.name);   // includes hidden costs and "your cost of college"
    const be = curve ? breakEvenYear(curve) : null;
    return {
      name: m.name,
      cells: st ? [
        m.name, m.category, st.n.toLocaleString(), fmtMoney(st.medDebt), fmtMoney(st.medEarnings),
        ratio(st)?.toFixed(2) ?? "–", fmtMoney(hidden), fmtMoney(adjustedMedianRoi(st, hidden)),
        be === null ? "> 10 yrs" : `yr ${be.toFixed(1)}`,
      ] : [m.name, m.category, "0", "–", "–", "–", "–", "–", "–"],
    };
  });

  tbody.selectAll("tr")
    .data(rows, (d) => d.name)
    .join((enter) => enter.append("tr")
      .attr("tabindex", 0)
      .style("cursor", "pointer")
      .on("click", (event, d) => toggleMajor(d.name))
      .on("keydown", (event, d) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleMajor(d.name); }
      }))
    .classed("selected", (d) => isHighlighted(d.name))
    .attr("aria-selected", (d) => isHighlighted(d.name))
    .selectAll("td")
    .data((d) => d.cells)
    .join("td")
    .text((d) => d);
}

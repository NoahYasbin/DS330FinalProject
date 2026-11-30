// ---------------------------------------------------------------------------
// main.js: load the JSON, start every chart, and connect them to the state.
// ---------------------------------------------------------------------------

import { state, subscribe, setState } from "./state.js";
import { initControls, updateControls } from "./controls.js";
import * as sunburst from "./charts/sunburst.js";
import * as beeswarm from "./charts/beeswarm.js";
import * as breakeven from "./charts/breakeven.js";
import * as sankey from "./charts/sankey.js";
import * as table from "./charts/table.js";

const charts = [sunburst, beeswarm, breakeven, sankey, table];

async function start() {
  const [majors, categories, curves, grads] = await Promise.all([
    d3.json("data/majors.json"),
    d3.json("data/categories.json"),
    d3.json("data/breakeven.json"),
    d3.json("data/grads_sample.json"),
  ]);
  state.data = { majors, categories, curves, grads };

  initControls();
  charts.forEach((chart) => chart.init());

  // Every state change: update the controls, then every chart.
  subscribe((s, changed) => {
    updateControls(s, changed);
    charts.forEach((chart) => chart.update(s, changed));
  });

  // First draw.
  setState({});
}

start().catch((err) => {
  console.error(err);
  document.getElementById("charts").insertAdjacentHTML(
    "afterbegin",
    `<p class="card">Could not load the data. Run <code>python -m http.server</code> in the repo
     folder and open <code>http://localhost:8000</code> (opening index.html directly doesn't work).</p>`
  );
});

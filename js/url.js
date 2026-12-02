// ---------------------------------------------------------------------------
// url.js: keep the current view in the address bar so it can be shared.
//
// Example: index.html?field=Engineering&tier=ivy_elite&hidden=off
//   tier, region, internship   filters (left out when "all")
//   major or field             the selection
//   hidden=off                 hidden costs toggled off
//   books, tech, fees          the user's own costs from the sliders
//   price                      your 4-year net price ("your cost of college")
//   y=own                      break-even panels use their own y-axis
//
// Only settings that differ from the defaults are written, so the default view is a clean URL.
// ---------------------------------------------------------------------------

import { SLIDERS } from "./config.js";

/** Read the URL and return the state changes it describes. Unknown values are ignored. */
export function readUrlState(data) {
  const p = new URLSearchParams(window.location.search);
  const changes = {};

  const filters = { tier: "all", region: "all", internship: "all" };
  if (data.tiers.includes(p.get("tier"))) filters.tier = p.get("tier");
  if (data.regions.includes(p.get("region"))) filters.region = p.get("region");
  if (["0", "1"].includes(p.get("internship"))) filters.internship = p.get("internship");
  changes.filters = filters;

  if (data.majors.some((m) => m.name === p.get("major"))) changes.selectedMajor = p.get("major");
  else if (data.categories.includes(p.get("field"))) changes.selectedCategory = p.get("field");

  if (p.get("hidden") === "off") changes.hiddenOn = false;
  if (p.get("y") === "own") changes.independentY = true;
  const price = Number(p.get("price"));
  if (p.has("price") && p.get("price") !== "" && Number.isFinite(price) && price >= 0) changes.customNetPrice = price;

  // Custom costs: only if at least one is in the URL; missing ones use the slider start value.
  if (Object.keys(SLIDERS).some((k) => p.has(k))) {
    changes.customCosts = {};
    for (const [k, s] of Object.entries(SLIDERS)) {
      const v = Number(p.get(k));
      changes.customCosts[k] = p.has(k) && Number.isFinite(v) && v >= 0 ? v : s.start;
    }
  }
  return changes;
}

let writeTimer = null;

/**
 * Write the current state into the URL without adding a browser history entry.
 * Waits until changes pause for 250 ms: dragging a slider fires dozens of changes
 * per second, and Safari throws an error after ~100 URL updates in 10 seconds.
 */
export function writeUrlState(state) {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => writeUrlNow(state), 250);
}

function writeUrlNow(state) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state.filters)) if (v !== "all") p.set(k, v);
  if (state.selectedMajor) p.set("major", state.selectedMajor);
  if (state.selectedCategory) p.set("field", state.selectedCategory);
  if (!state.hiddenOn) p.set("hidden", "off");
  if (state.customCosts) for (const [k, v] of Object.entries(state.customCosts)) p.set(k, v);
  if (state.customNetPrice !== null) p.set("price", state.customNetPrice);
  if (state.independentY) p.set("y", "own");

  const query = p.toString();
  const url = window.location.pathname + (query ? `?${query}` : "") + window.location.hash;
  history.replaceState(null, "", url);
}

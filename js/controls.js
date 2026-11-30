// ---------------------------------------------------------------------------
// controls.js: filters, search box, hidden-cost toggle and "your costs" sliders.
// Plain DOM code. Each control only calls setState(); the charts react on their own.
// ---------------------------------------------------------------------------

import { SLIDERS, TIER_LABELS } from "./config.js";
import { state, setState, defaultSliderValues } from "./state.js";

const $ = (id) => document.getElementById(id);
const capitalize = (s) => s[0].toUpperCase() + s.slice(1);

export function initControls() {
  const { tiers, regions, majors } = state.data.majors;

  // ---- Filter dropdowns ----
  tiers.forEach((t) => $("filter-tier").add(new Option(TIER_LABELS[t], t)));
  regions.forEach((r) => $("filter-region").add(new Option(capitalize(r), r)));

  for (const name of ["tier", "region", "internship"]) {
    $(`filter-${name}`).addEventListener("change", (e) => {
      setState({ filters: { ...state.filters, [name]: e.target.value } });
    });
  }

  // ---- Search box: pick a major from the list (or type part of a name + Enter) ----
  majors.forEach((m) => $("major-list").append(new Option(m.name)));
  const findMajor = (text) => {
    const q = text.trim().toLowerCase();
    if (!q) return null;
    return (majors.find((m) => m.name.toLowerCase() === q)
         || majors.find((m) => m.name.toLowerCase().includes(q)) || {}).name || null;
  };
  // "input" fires when a datalist option is chosen; only select on an exact match there.
  $("search").addEventListener("input", (e) => {
    const exact = majors.find((m) => m.name.toLowerCase() === e.target.value.trim().toLowerCase());
    if (exact) setState({ selectedMajor: exact.name });
  });
  $("search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const match = findMajor(e.target.value);
      if (match) {
        setState({ selectedMajor: match });
        e.target.value = match;
      }
    }
  });

  $("clear-selection").addEventListener("click", () => setState({ selectedMajor: null }));

  // Esc anywhere clears the selection.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selectedMajor) setState({ selectedMajor: null });
  });

  // ---- Hidden-cost toggle ----
  $("toggle-hidden").addEventListener("change", (e) => setState({ hiddenOn: e.target.checked }));

  // ---- Sliders: each one is a range input paired with a number input ----
  const container = $("sliders");
  for (const [key, s] of Object.entries(SLIDERS)) {
    const row = document.createElement("div");
    row.className = "slider-row";
    row.innerHTML = `
      <label for="slider-${key}">${s.label}</label>
      <input type="range" id="slider-${key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.start}">
      <input type="number" id="number-${key}" min="${s.min}" step="${s.step}" value="${s.start}"
             aria-label="${s.label} in dollars">`;
    container.append(row);

    const range = row.querySelector('input[type="range"]');
    const number = row.querySelector('input[type="number"]');
    // "input" fires continuously while dragging, so the charts update right away.
    range.addEventListener("input", () => { number.value = range.value; applySliders(); });
    number.addEventListener("input", () => {
      if (number.value === "") return;
      range.value = number.value;   // the number box may go above the slider's max
      applySliders();
    });
  }

  $("reset-costs").addEventListener("click", () => {
    setSliderInputs(defaultSliderValues());
    setState({ customCosts: null });
  });
}

/** Read all sliders and store them as the user's own costs. */
function applySliders() {
  const values = {};
  for (const key of Object.keys(SLIDERS)) {
    values[key] = Math.max(0, Number($(`number-${key}`).value) || 0);
  }
  setState({ customCosts: values });
}

function setSliderInputs(values) {
  for (const [key, v] of Object.entries(values)) {
    $(`slider-${key}`).value = v;
    $(`number-${key}`).value = v;
  }
}

/** Keep the controls in sync with the state (e.g. when a chart click selects a major). */
export function updateControls(s) {
  $("selection-chip").hidden = !s.selectedMajor;
  $("selection-name").textContent = s.selectedMajor || "";
  if (!s.selectedMajor && document.activeElement !== $("search")) $("search").value = "";

  document.body.classList.toggle("hidden-on", s.hiddenOn);
  document.querySelectorAll("#sliders input").forEach((el) => (el.disabled = !s.hiddenOn));

  $("cost-mode").textContent = !s.hiddenOn
    ? "Hidden costs excluded"
    : s.customCosts
      ? `Using your costs: ${d3.format("$,")(s.customCosts.books + s.customCosts.tech + s.customCosts.fees)} per major`
      : "Using per-major defaults from config.js";
}

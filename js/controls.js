// ---------------------------------------------------------------------------
// controls.js: filters, search box, hidden-cost toggle and "your costs" sliders.
// Plain DOM code. Each control only calls setState(); the charts react on their own.
// ---------------------------------------------------------------------------

import { SLIDERS, TIER_LABELS } from "./config.js";
import { state, setState, clearSelection, defaultSliderValues, selectionStats, fmtMoney } from "./state.js";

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

  // ---- Search box: pick a major or a field from the list (or type part of a name + Enter) ----
  const { categories } = state.data.majors;
  majors.forEach((m) => $("major-list").append(new Option(m.name)));
  categories.forEach((c) => $("major-list").append(new Option(`${c} (field)`)));

  // Turn search text into a selection: {selectedMajor} or {selectedCategory}, or null.
  const findSelection = (text, exactOnly) => {
    const raw = text.trim().toLowerCase();
    const wantsField = raw.endsWith("(field)");          // picked "Business (field)" from the list
    const q = raw.replace(/\s*\(field\)$/, "");
    if (!q) return null;
    const exact = (list) => list.find((n) => n.toLowerCase() === q);
    const partial = (list) => list.find((n) => n.toLowerCase().includes(q));
    const majorNames = majors.map((m) => m.name);
    const cat = exact(categories) || (!exactOnly && partial(categories));
    if (wantsField && cat) return { selectedMajor: null, selectedCategory: cat };
    // Otherwise majors win over fields ("Business" is both a major and a field).
    const major = exact(majorNames) || (!exactOnly && partial(majorNames));
    if (major) return { selectedMajor: major, selectedCategory: null };
    if (cat) return { selectedMajor: null, selectedCategory: cat };
    return null;
  };
  // "input" fires when a datalist option is chosen; only select on an exact match there.
  $("search").addEventListener("input", (e) => {
    const sel = findSelection(e.target.value, true);
    if (sel) setState(sel);
  });
  $("search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const sel = findSelection(e.target.value, false);
      if (sel) {
        setState(sel);
        e.target.value = sel.selectedMajor || `${sel.selectedCategory} (field)`;
      }
    }
  });

  $("clear-selection").addEventListener("click", clearSelection);

  // Esc anywhere clears the selection.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (state.selectedMajor || state.selectedCategory)) clearSelection();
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

  // ---- Your cost of college: replaces every major's net price while it's set ----
  $("net-price").addEventListener("input", (e) => {
    // An empty box means "no price of my own": go back to the dataset values.
    const value = e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0);
    setState({ customNetPrice: value });
  });
  // Leaving an empty box: show the dataset value again.
  $("net-price").addEventListener("blur", () => updateNetPrice(state));
  $("reset-net-price").addEventListener("click", () => {
    setState({ customNetPrice: null });
    $("net-price").focus();
  });

  // ---- Break-even y-axis option ----
  $("toggle-independent-y").addEventListener("change", (e) => setState({ independentY: e.target.checked }));

  // ---- Copy link: the URL already holds the current view (see url.js) ----
  $("copy-link").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      $("copy-status").textContent = "Link copied!";
    } catch {
      $("copy-status").textContent = "Couldn't copy. Use the address bar instead.";
    }
    setTimeout(() => ($("copy-status").textContent = ""), 2500);
  });
}

/**
 * The "your cost of college" box: shows the dataset's median net price for the current
 * selection until the user types their own, then compares the two.
 */
function updateNetPrice(s) {
  const { stats, label } = selectionStats();
  const base = stats ? stats.medNetCost : null;
  const input = $("net-price");
  const custom = s.customNetPrice;

  if (document.activeElement !== input) input.value = custom ?? base ?? "";
  input.classList.toggle("custom", custom !== null);
  $("reset-net-price").hidden = custom === null;

  let text = "";
  if (base !== null && custom === null) {
    text = `Dataset median for ${label}: ${fmtMoney(base)}`;
  } else if (base !== null) {
    const diff = custom - base;
    text = diff === 0 ? `Same as the ${label} median`
      : `${fmtMoney(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the ${label} median (${fmtMoney(base)})`;
  }
  $("net-price-base").textContent = text;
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

/**
 * Keep the controls in sync with the state, e.g. when a chart click selects a major,
 * a takeaway button changes the filters, or the page opens from a shared link.
 */
export function updateControls(s) {
  $("filter-tier").value = s.filters.tier;
  $("filter-region").value = s.filters.region;
  $("filter-internship").value = s.filters.internship;
  $("toggle-hidden").checked = s.hiddenOn;
  $("toggle-independent-y").checked = s.independentY;

  // Don't overwrite a box the user is typing in.
  const typing = document.activeElement && document.activeElement.closest("#sliders");
  if (!typing) setSliderInputs(s.customCosts || defaultSliderValues());
  updateNetPrice(s);

  const label = s.selectedMajor || (s.selectedCategory ? `${s.selectedCategory} (all majors)` : "");
  $("selection-chip").hidden = !label;
  $("selection-name").textContent = label;
  if (!label && document.activeElement !== $("search")) $("search").value = "";

  document.body.classList.toggle("hidden-on", s.hiddenOn);
  document.body.classList.toggle("custom-price", s.customNetPrice !== null);
  document.querySelectorAll("#sliders input").forEach((el) => (el.disabled = !s.hiddenOn));

  $("cost-mode").textContent = !s.hiddenOn
    ? "Hidden costs excluded"
    : s.customCosts
      ? `Using your costs: ${d3.format("$,")(s.customCosts.books + s.customCosts.tech + s.customCosts.fees)} per major`
      : "Using per-major defaults from config.js";
}

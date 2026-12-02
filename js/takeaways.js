// ---------------------------------------------------------------------------
// takeaways.js: the "Key takeaways" cards at the top of the page.
//
// The sentences are calculated from the data (all graduates, hidden costs from
// config.js) when the page loads, so they stay correct if the data or the
// hidden-cost numbers change. Each card's button sets up the matching view.
// ---------------------------------------------------------------------------

import { HIDDEN_COSTS } from "./config.js";
import { state, setState, fmtMoney } from "./state.js";
import { breakEvenYear } from "./charts/breakeven.js";

const ALL = "all|all|all";

/** Break-even year and ROI for every major, for all graduates with default hidden costs. */
function majorFacts() {
  const { majors, stats } = state.data.majors;
  return majors.map((m) => {
    const c = HIDDEN_COSTS[m.name] || { books: 0, tech: 0, fees: 0 };
    const hidden = c.books + c.tech + c.fees;
    const curve = state.data.curves.curves[ALL][m.name].map((v) => v - hidden);
    return { ...m, breakEven: breakEvenYear(curve), roi: stats[ALL][m.name].medRoi - hidden };
  });
}

const listNames = (names) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Build the list of takeaway cards. Cards whose pattern isn't in the data are left out. */
function buildTakeaways() {
  const facts = majorFacts();
  const cards = [];
  const all = { tier: "all", region: "all", internship: "all" };

  // 1. Fastest payback.
  const paying = facts.filter((f) => f.breakEven !== null).sort((a, b) => a.breakEven - b.breakEven);
  if (paying.length) {
    const fastest = paying[0];
    const withinTwo = paying.filter((f) => f.breakEven <= 2).length;
    cards.push({
      title: `${fastest.category} pays off fastest`,
      text: `${fastest.name} breaks even in year ${fastest.breakEven.toFixed(1)}, and
             ${withinTwo} of ${facts.length} majors break even within 2 years.`,
      button: `Show ${fastest.category}`,
      view: { filters: all, selectedCategory: fastest.category, selectedMajor: null },
      target: "breakeven-title",
    });
  }

  // 2. Majors that never break even within the 10-year window.
  const never = facts.filter((f) => f.breakEven === null);
  if (never.length) {
    const worst = never.reduce((a, b) => (a.roi < b.roi ? a : b));
    cards.push({
      title: `${never.length} majors never break even in 10 years`,
      text: `${listNames(never.map((f) => f.name))}. ${worst.name} is furthest behind,
             with a median net ROI of ${fmtMoney(worst.roi)}.`,
      button: `Show ${worst.category}`,
      view: { filters: all, selectedCategory: worst.category, selectedMajor: null },
      target: "breakeven-title",
    });
  }

  // 3. Positive ROI on paper, but loan interest keeps graduates behind.
  const paradox = never.filter((f) => f.roi > 0);
  if (paradox.length) {
    cards.push({
      title: "Positive ROI isn't the same as paid off",
      text: `${listNames(paradox.map((f) => f.name))} ${paradox.length === 1 ? "has" : "have"} a positive
             median net ROI, but loan interest leaves the typical graduate still behind after 10 years.`,
      button: `Show ${paradox[0].name}`,
      view: { filters: all, selectedMajor: paradox[0].name, selectedCategory: null },
      target: "breakeven-title",
    });
  }

  // 4. Internships.
  const stats = state.data.majors.stats;
  const withIntern = stats["all|all|1"].ALL.medRoi;
  const without = stats["all|all|0"].ALL.medRoi;
  if (withIntern > without) {
    cards.push({
      title: "Internships pay",
      text: `Median net ROI is ${fmtMoney(withIntern)} for graduates who had an internship vs.
             ${fmtMoney(without)} for those who didn't (${(withIntern / without).toFixed(1)}×).`,
      button: "Show internship grads",
      view: { filters: { ...all, internship: "1" }, selectedMajor: null, selectedCategory: null },
      target: "beeswarm-title",
    });
  }
  return cards;
}

export function initTakeaways() {
  const container = document.getElementById("takeaway-cards");
  for (const card of buildTakeaways()) {
    const el = document.createElement("article");
    el.className = "takeaway";
    el.innerHTML = `<h3>${card.title}</h3><p>${card.text}</p>`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${card.button} →`;
    button.addEventListener("click", () => {
      setState(card.view);
      document.getElementById(card.target).scrollIntoView({ behavior: "smooth", block: "start" });
    });
    el.append(button);
    container.append(el);
  }
}

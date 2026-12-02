// ---------------------------------------------------------------------------
// config.js: numbers and colors you may want to edit. No logic lives here.
// ---------------------------------------------------------------------------

// HIDDEN COSTS PER MAJOR (4-year totals, US dollars)
//
// KNOWN LIMITATION: the dataset has a flat $5,000 hidden cost for every graduate
// (4 years x ~$1,250/yr College Board books & supplies estimate). Until we collect
// real numbers, every major uses that same $5,000 as "books". Replace these values
// with researched costs (e.g. a $2,500 laptop for Computer Science, studio fees for
// Fine Arts, licensing exams for Nursing) and the whole site updates.
//
//   books = textbooks, lab kits, art supplies, uniforms
//   tech  = laptop, software licenses, calculators
//   fees  = lab/studio/course fees, licensing exams
export const HIDDEN_COSTS = {
  "Computer Science":       { books: 5000, tech: 0, fees: 0 },
  "Electrical Engineering": { books: 5000, tech: 0, fees: 0 },
  "Chemical Engineering":   { books: 5000, tech: 0, fees: 0 },
  "Computer Engineering":   { books: 5000, tech: 0, fees: 0 },
  "Mechanical Engineering": { books: 5000, tech: 0, fees: 0 },
  "Nursing":                { books: 5000, tech: 0, fees: 0 },
  "Business Analytics":     { books: 5000, tech: 0, fees: 0 },
  "Economics":              { books: 5000, tech: 0, fees: 0 },
  "Finance":                { books: 5000, tech: 0, fees: 0 },
  "Business":               { books: 5000, tech: 0, fees: 0 },
  "Marketing":              { books: 5000, tech: 0, fees: 0 },
  "Biology":                { books: 5000, tech: 0, fees: 0 },
  "Communications":         { books: 5000, tech: 0, fees: 0 },
  "Criminal Justice":       { books: 5000, tech: 0, fees: 0 },
  "Social Work":            { books: 5000, tech: 0, fees: 0 },
  "Psychology":             { books: 5000, tech: 0, fees: 0 },
  "Education":              { books: 5000, tech: 0, fees: 0 },
  "Humanities":             { books: 5000, tech: 0, fees: 0 },
  "Fine Arts":              { books: 5000, tech: 0, fees: 0 },
};

// Starting values and ranges for the "Your costs" sliders (4-year totals).
export const SLIDERS = {
  tech:  { label: "Laptop & tech",       min: 0, max: 6000,  step: 50,  start: 0 },
  books: { label: "Textbooks & supplies", min: 0, max: 10000, step: 100, start: 5000 },
  fees:  { label: "Course & lab fees",   min: 0, max: 10000, step: 100, start: 0 },
};

// Below this many graduates, tooltips warn that the median is unreliable.
export const SMALL_SAMPLE = 30;

// ---- Colors --------------------------------------------------------------
export const NAVY = "#14213D";
export const GOLD = "#FCA311";   // used only to mark the selected major

// Institution tier: Okabe-Ito palette (designed to stay distinct for
// common kinds of color blindness). Order matches data/prepare.py TIERS.
export const TIER_COLORS = {
  ivy_elite:  "#0072B2",
  top_public: "#56B4E9",
  mid_tier:   "#009E73",
  regional:   "#E69F00",
  for_profit: "#CC79A7",
};
export const TIER_LABELS = {
  ivy_elite: "Ivy / elite",
  top_public: "Top public",
  mid_tier: "Mid-tier",
  regional: "Regional",
  for_profit: "For-profit",
};

// Debt-to-earnings diverging scale: teal = low debt for the income (good),
// brown = high (bad), light gray at 1.0 = debt equals one year of earnings.
// Brown-teal (BrBG) is color-blind safe.
export const RATIO_DOMAIN = [0.5, 1.0, 1.5];

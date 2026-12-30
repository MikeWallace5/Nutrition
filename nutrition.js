// Pure logic: barcodes, Open Food Facts parsing, daily totals. No DOM in here.

// `off` is the Open Food Facts field; `factor` converts its unit (grams) to ours.
// `dv` is the FDA daily value for adults (2,000 calorie diet).
export const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: '', off: 'energy-kcal', factor: 1 },
  { key: 'fat', label: 'Total fat', unit: 'g', off: 'fat', factor: 1, dv: 78 },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', off: 'saturated-fat', factor: 1, dv: 20, sub: 1 },
  { key: 'transFat', label: 'Trans fat', unit: 'g', off: 'trans-fat', factor: 1, sub: 1 },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', off: 'cholesterol', factor: 1e3, dv: 300 },
  { key: 'sodium', label: 'Sodium', unit: 'mg', off: 'sodium', factor: 1e3, dv: 2300 },
  { key: 'carbs', label: 'Total carbohydrate', unit: 'g', off: 'carbohydrates', factor: 1, dv: 275 },
  { key: 'fiber', label: 'Dietary fiber', unit: 'g', off: 'fiber', factor: 1, dv: 28, sub: 1 },
  { key: 'sugars', label: 'Total sugars', unit: 'g', off: 'sugars', factor: 1, sub: 1 },
  { key: 'addedSugars', label: 'Added sugars', unit: 'g', off: 'added-sugars', factor: 1, dv: 50, sub: 2 },
  { key: 'protein', label: 'Protein', unit: 'g', off: 'proteins', factor: 1, dv: 50 },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg', off: 'vitamin-d', factor: 1e6, dv: 20, micro: true },
  { key: 'calcium', label: 'Calcium', unit: 'mg', off: 'calcium', factor: 1e3, dv: 1300, micro: true },
  { key: 'iron', label: 'Iron', unit: 'mg', off: 'iron', factor: 1e3, dv: 18, micro: true },
  { key: 'potassium', label: 'Potassium', unit: 'mg', off: 'potassium', factor: 1e3, dv: 4700, micro: true },
];

export function hasValidCheckDigit(code) {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}

// UPC-E is the short code on small packages. Databases list the full UPC-A.
export function expandUpcE(code) {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [n, a, b, c, d, e, f, check] = code;
  let body;
  if (f <= '2') body = a + b + f + '0000' + c + d + e;
  else if (f === '3') body = a + b + c + '00000' + d + e;
  else if (f === '4') body = a + b + c + d + '00000' + e;
  else body = a + b + c + d + e + '0000' + f;
  const full = n + body + check;
  return hasValidCheckDigit(full) ? full : null;
}

// Returns one canonical code (EAN-13 or EAN-8), or null if it was misread or mistyped.
export function normalizeBarcode(raw, format = '') {
  let code = String(raw).replace(/[\s-]/g, '');
  if (code.length === 8 && (format === 'upc_e' || !hasValidCheckDigit(code))) {
    code = expandUpcE(code) ?? '';
  }
  if (!hasValidCheckDigit(code)) return null;
  if (code.length === 12) return '0' + code;
  if (code.length === 14 && code[0] === '0') return code.slice(1);
  return code;
}

export function toNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export const NOVA = {
  1: 'Unprocessed or minimally processed',
  2: 'Processed cooking ingredient',
  3: 'Processed',
  4: 'Ultra-processed',
};

// Health grades: Nutri-Score 'a' to 'e' and NOVA 1 to 4. Null means the database has no grade.
export function parseGrades(product, now = Date.now()) {
  const nutri = String(product?.nutriscore_grade ?? '').toLowerCase();
  const nova = Number(product?.nova_group);
  return { nutri: /^[a-e]$/.test(nutri) ? nutri : null, nova: NOVA[nova] ? nova : null, at: now };
}

// Saved foods to look up: never checked, or still missing a grade a month after the last look.
export function needsGrades(food, now = Date.now()) {
  if (!food.code) return false;
  if (!food.grades) return true;
  return (!food.grades.nutri || !food.grades.nova) && now - food.grades.at > 30 * 864e5;
}

// Turns an Open Food Facts product into our food shape, with amounts per serving.
// A nutrient the database doesn't list stays null; it is never treated as zero.
export function parseProduct(product, code) {
  const n = product.nutriments ?? {};
  const quantity = toNumber(product.serving_quantity) || null;
  const unit = product.serving_quantity_unit === 'ml' ? 'ml' : 'g';

  const read = (field, suffix) => toNumber(n[`${field}_${suffix}`]);
  const amount = (suffix) => (def) => {
    let v = read(def.off, suffix);
    if (v === null && def.key === 'calories') {
      const kj = read('energy-kj', suffix) ?? read('energy', suffix);
      if (kj !== null) v = kj / 4.184;
    }
    return v === null ? null : v * def.factor;
  };
  const serving = amount('serving');
  const per100 = amount('100g');

  const servingKnown = quantity !== null || NUTRIENTS.some((d) => serving(d) !== null);
  const nutrients = {};
  for (const def of NUTRIENTS) {
    const direct = serving(def);
    const hundred = per100(def);
    if (!servingKnown) nutrients[def.key] = hundred;
    else if (direct !== null) nutrients[def.key] = direct;
    else nutrients[def.key] = hundred !== null && quantity ? (hundred * quantity) / 100 : null;
  }

  return {
    code,
    name: product.product_name || product.product_name_en || '',
    brand: (Array.isArray(product.brands) ? product.brands[0] : product.brands?.split(',')[0])?.trim() || '',
    serving: servingKnown ? product.serving_size || (quantity ? `${quantity} ${unit}` : '1 serving') : `100 ${unit}`,
    servingAmount: servingKnown ? quantity : 100,
    servingUnit: unit,
    nutrients,
    grades: parseGrades(product),
  };
}

// Adds up entries of { food, servings }. `missing` counts foods that don't list a nutrient.
export function sumEntries(entries) {
  const totals = {};
  const missing = {};
  for (const { key } of NUTRIENTS) {
    const known = entries.filter((e) => (e.food.nutrients[key] ?? null) !== null);
    missing[key] = entries.length - known.length;
    totals[key] = known.length || !entries.length
      ? known.reduce((s, e) => s + e.food.nutrients[key] * e.servings, 0)
      : null;
  }
  return { totals, missing };
}

const sameText = (a, b) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

// A remembered food's key: its barcode, or an id we made up if it was entered by hand.
export const foodKey = (food) => food.code || food.id || null;

// Typing the same food in again updates the remembered one instead of adding a twin.
export function findHandEntered(foods, name, serving) {
  return Object.values(foods).find((f) => !f.code && sameText(f.name, name) && sameText(f.serving, serving)) ?? null;
}

// Logs from the first version have hand-entered foods with no id. Give them one and remember them.
export function rememberLooseFoods(store, makeId) {
  let changed = false;
  for (const entry of Object.values(store.days).flat()) {
    if (foodKey(entry.food)) continue;
    const known = findHandEntered(store.foods, entry.food.name, entry.food.serving);
    entry.food.id = known?.id ?? makeId();
    if (!known) store.foods[entry.food.id] = entry.food;
    changed = true;
  }
  return changed;
}

// Every remembered food, most recently logged first, with the amount last eaten.
export function listFoods(store) {
  const last = {};
  const own = {}; // amounts eaten on their own, which beat amounts eaten in a meal
  for (const entry of Object.values(store.days).flat()) {
    const key = foodKey(entry.food);
    const at = parseInt(entry.id, 10) || 0; // ids start with the time they were logged
    if (!key) continue;
    if (!last[key] || at >= last[key].at) last[key] = { at, servings: entry.servings };
    if (!entry.meal && (!own[key] || at >= own[key].at)) own[key] = { at, servings: entry.servings };
  }
  for (const key of Object.keys(own)) last[key].servings = own[key].servings;
  return Object.entries(store.foods)
    .map(([key, food]) => ({ key, food, at: 0, servings: 1, ...last[key] }))
    .sort((a, b) => b.at - a.at || a.food.name.localeCompare(b.food.name));
}

// A meal's foods at a given portion, using the latest numbers for foods still remembered.
export function mealItems(meal, foods, portion = 1) {
  return meal.items.map(({ food, servings }) => ({
    food: foods[foodKey(food)] ?? food,
    servings: servings * portion,
  }));
}

// Folds a day's entries into rows: a single food, or a meal with the entries logged as part of it.
export function groupEntries(entries) {
  const rows = [];
  const meals = {};
  for (const entry of entries) {
    if (!entry.meal) rows.push({ entry });
    else if (meals[entry.meal.log]) meals[entry.meal.log].entries.push(entry);
    else rows.push(meals[entry.meal.log] = { meal: entry.meal, entries: [entry] });
  }
  return rows;
}

export function searchFoods(list, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(({ food }) => {
    const text = `${food.name} ${food.brand ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function formatAmount(value, unit) {
  const decimals = (unit === 'g' || unit === 'mcg') && value < 10 ? 1 : unit === 'mg' && value < 10 ? 1 : 0;
  return Number(value.toFixed(decimals)).toLocaleString('en-US') + unit;
}

export function dateKey(date) {
  const p = (x) => String(x).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + days));
}

// Keyword search: common foods from usda.json, and packaged foods from Open Food Facts.

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Close enough to match "eggs" with "egg" and "strawberry" with "strawberries".
const stem = (w) => {
  // berry, berries -> berri; cookie, cookies -> cooki (and never "cook")
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('ie')) return w.slice(0, -1);
  if (w.length > 4 && /(oes|ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('y')) return `${w.slice(0, -1)}i`;
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
};
const wordsOf = (s) => plain(s).replace(/['’]/g, '').split(/[^a-z0-9%]+/).filter(Boolean);
// The USDA's word for some things people call by another name.
const ALSO = { soda: 'carbonated', fries: 'french', oatmeal: 'oats', yoghurt: 'yogurt', prawn: 'shrimp', garbanzo: 'chickpeas' };
const FILLER = new Set(['a', 'an', 'and', 'of', 'the', 'with', 'in', 'or']);

const queryWords = (query) => wordsOf(query).filter((w) => !FILLER.has(w)).map((w) => ({ typed: w, word: stem(w), also: ALSO[w] && stem(ALSO[w]) }));

// Lower is better; null means it doesn't match.
function score(entry, query) {
  let total = 0;
  const hit = new Set();
  for (const { typed, word, also } of query) {
    let best = null;
    entry.words.forEach((w, i) => {
      const exact = w === word;
      if (!exact && !w.startsWith(typed) && w !== also) return;
      const cost = Math.min(i, 8) * 0.6 + (exact ? 0 : w === also ? 1 : 4);
      if (!best || cost < best.cost) best = { cost, i };
    });
    if (!best && entry.extra?.some((w) => w === word || w.startsWith(typed))) { total += 2; continue; }
    if (!best) return null;
    total += best.cost;
    hit.add(best.i);
  }
  if (!hit.has(0)) total += 3;
  return total + (entry.words.length - hit.size) * 0.35 + entry.penalty;
}

function indexFoods(data) {
  data.index ??= data.foods.map(([, name, , , usual, also]) => (usual ? {
    // An everyday food: matched by the name people use, and put first.
    words: wordsOf(usual).filter((w) => !FILLER.has(w)).map(stem), extra: wordsOf(also).map(stem), penalty: -8,
  } : {
    words: wordsOf(name).filter((w) => !FILLER.has(w)).map(stem),
    // Brand and restaurant items are in capitals; plain foods should come first.
    penalty: (/\b[A-Z][A-Z'&.]{2,}/.test(name.replace(/\b(USDA|NFS|UHT|BBQ)\b/g, '')) ? 5 : 0)
      + (/industrial|alaska native|navajo|apache|hopi|shoshone|imitation|infant|formulated|dehydrated|unprepared|dry mix|powder/i.test(name) ? 3 : 0),
  }));
  return data.index;
}

export function searchUsda(data, text, { limit = 30, skip = new Set() } = {}) {
  const query = queryWords(text);
  if (!query.length) return [];
  return indexFoods(data)
    .map((entry, i) => ({ i, s: score(entry, query) }))
    .filter(({ i, s }) => s !== null && !skip.has(data.foods[i][1]))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map(({ i }) => usdaFood(data, i));
}

const round = (n) => Number(n.toFixed(2));

// Our food shape, with amounts per serving. The first listed measure is the serving and
// the rest stay available as units: { name, grams } for one of each.
export function usdaFood(data, i) {
  const [ndb, official, per100, listed, usual] = data.foods[i];
  const name = usual ?? official;
  const [amount, unit, grams] = listed[0] ?? [100, 'g', 100];
  const nutrients = {};
  data.keys.forEach((key, k) => { nutrients[key] = per100[k] === null ? null : (per100[k] * grams) / 100; });
  return {
    code: null, id: `usda-${ndb}`, name, brand: '',
    serving: listed.length && unit !== 'g' ? `${amount} ${unit} (${round(grams)} g)` : '100 g',
    servingAmount: grams, servingUnit: 'g',
    measures: listed.filter(([, measure]) => measure !== 'g').map(([n, measure, g]) => ({ name: measure, grams: round(g / n) })),
    nutrients, usda: official,
  };
}

// Plain words only, so nothing typed is read as search syntax.
export const cleanQuery = (text) => text.replace(/[^\p{L}\p{N}%'’ ]+/gu, ' ').replace(/\s+/g, ' ').trim();

const text = (v) => {
  if (Array.isArray(v)) return text(v[0]);
  if (v && typeof v === 'object') return text(v.en ?? v.main ?? Object.values(v)[0]);
  return typeof v === 'string' ? v.trim() : '';
};

// Packaged results from either Open Food Facts search: just enough to choose one.
// Products sold in the US come first, otherwise the order is kept.
export function parseHits(json) {
  const seen = new Set();
  const hits = [];
  for (const p of json?.hits ?? json?.products ?? []) {
    const code = String(p.code ?? '');
    const name = text(p.product_name) || text(p.product_name_en);
    if (!/^\d{8,14}$/.test(code) || !name || seen.has(code)) continue;
    seen.add(code);
    const kcal = Number(p.nutriments?.['energy-kcal_serving']);
    const grade = String(p.nutriscore_grade ?? p.nutrition_grades ?? '').toLowerCase();
    hits.push({
      code, name,
      brand: text(p.brands).split(',')[0].trim(),
      serving: text(p.serving_size),
      calories: p.nutriments?.['energy-kcal_serving'] != null && Number.isFinite(kcal) ? kcal : null,
      nutri: /^[a-e]$/.test(grade) ? grade : null,
      us: [].concat(p.countries_tags ?? p.countries ?? []).includes('en:united-states'),
    });
  }
  return [...hits.filter((h) => h.us), ...hits.filter((h) => !h.us)];
}

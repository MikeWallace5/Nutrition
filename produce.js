// Produce lookup by PLU code or name. Data comes from produce.json (see tools/build-produce.py).

const SIZES = { s: 'small', m: 'medium', l: 'large' };

export const isPlu = (text) => /^\d{4,5}$/.test(text.trim());

// Our food shape for one item, with amounts per serving.
function makeFood(data, index, { id, name, size = 'm', brand = '' }) {
  const item = data.foods[index];
  const [label, grams] = item.servings[SIZES[size]] ?? item.servings.medium;
  // Fresh produce has no added sugar or trans fat, and plants have no cholesterol.
  const nutrients = { transFat: 0, addedSugars: 0 };
  data.keys.forEach((key, i) => {
    const per100 = item.per100[i];
    nutrients[key] = per100 === null ? null : (per100 * grams) / 100;
  });
  nutrients.cholesterol ??= 0;
  return {
    code: null, id, name: name || item.name, brand,
    serving: label.endsWith(' g') ? label : `${label} (${grams} g)`,
    servingAmount: grams, servingUnit: 'g',
    nutrients, usda: item.usda,
  };
}

// Looks up a sticker's code. A 9 in front of a four-digit code means organic.
// kind: 'food' has nutrition, 'known' only a name, 'store' is set by each store, 'none' is not a code.
export function lookupPlu(data, text) {
  const plu = text.trim();
  if (!isPlu(plu)) return { kind: 'none', plu };
  const organic = plu.length === 5 && plu[0] === '9';
  const code = plu.length === 4 ? plu : organic || plu[0] === '0' ? plu.slice(1) : null;
  const id = `plu-${organic ? '9' : ''}${code}`;
  const brand = `${organic ? 'Organic, ' : ''}PLU ${organic ? plu : code}`;
  if (data.plu[code]) {
    const [index, name, size] = data.plu[code];
    return { kind: 'food', plu, food: makeFood(data, index, { id, name, size, brand }) };
  }
  if (data.known[code]) return { kind: 'known', plu, food: { id, name: data.known[code], brand } };
  if (data.store.includes(code)) return { kind: 'store', plu };
  return { kind: 'none', plu };
}

// Everything the table can name: each USDA food, then the varieties that have codes.
function listNames(data) {
  const names = new Map();
  data.foods.forEach((item, index) => { if (!names.has(item.name)) names.set(item.name, index); });
  for (const [index, name] of Object.values(data.plu)) if (name && !names.has(name)) names.set(name, index);
  return [...names];
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function searchProduce(data, query, limit = 60) {
  const q = plain(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  // "strawberry" should find "Strawberries", and "peppers" find "pepper".
  const stem = (w) => (w.length > 3 ? w.replace(/(ies|y|es|s)$/, '') : w);
  const rank = (name, index) => {
    const n = plain(name);
    return (n === q ? 0 : n.startsWith(stem(q)) ? 1 : 2) + (data.foods[index].name === name ? 0 : 2);
  };
  return listNames(data)
    .filter(([name]) => words.length || data.foods.some((f) => f.name === name))
    .filter(([name]) => words.every((w) => plain(name).split(/[\s(-]+/).some((part) => part.startsWith(stem(w)))))
    .sort((a, b) => (words.length ? rank(...a) - rank(...b) : 0) || a[0].localeCompare(b[0]))
    .slice(0, words.length ? limit : Infinity)
    .map(([name, index]) => makeFood(data, index, { id: `produce-${plain(name).replace(/[^a-z0-9]+/g, '-')}`, name }));
}

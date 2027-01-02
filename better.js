// Healthier alternatives: better-graded products in the same Open Food Facts category. No DOM here.

const GRADES = 'abcde';
export const betterGrades = (grade) => [...GRADES.slice(0, Math.max(0, GRADES.indexOf(grade)))];

// Categories so wide that "the same kind of food" would mean nothing.
const BROAD = new Set(['plant-based-foods-and-beverages', 'plant-based-foods', 'foods', 'groceries', 'snacks', 'sweet-snacks',
  'salty-snacks', 'beverages', 'beverages-and-beverages-preparations', 'meals', 'dairies', 'fermented-foods', 'fermented-milk-products',
  'meats-and-their-products', 'meats', 'seafood', 'fruits-and-vegetables-based-foods', 'cereals-and-potatoes', 'cereals-and-their-products',
  'frozen-foods', 'canned-foods', 'dried-products', 'condiments', 'spreads', 'sweet-spreads', 'breakfasts', 'desserts', 'fats',
  'non-alcoholic-beverages', 'alcoholic-beverages', 'undefined', 'null', 'other']);

// The closest categories first. The database lists them from general to specific.
export function comparisonCategories(product, limit = 3) {
  const all = [product?.compared_to_category, ...[...(product?.categories_tags ?? [])].reverse()];
  return [...new Set(all)].filter((c) => /^en:[a-z0-9-]+$/.test(c ?? '') && !BROAD.has(c.slice(3))).slice(0, limit);
}

export const categoryName = (tag) => {
  const words = tag.slice(3).replace(/-/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
};

export function searchUrl(category, grade) {
  const params = new URLSearchParams({
    categories_tags: category,
    nutrition_grades_tags: betterGrades(grade).join('|'),
    countries_tags: 'en:united-states',
    sort_by: 'popularity_key',
    page_size: '50',
    fields: 'code,product_name,brands,serving_size,nutriments,nutriscore_grade,nutrition_grades,nova_group,countries_tags',
  });
  return `https://world.openfoodfacts.org/api/v2/search?${params}`;
}

// What to compare, per 100 g: a difference counts when it is a fifth or more and at least `min`.
const COMPARED = [
  { field: 'sugars', label: 'sugar', min: 2, good: 'less' },
  { field: 'saturated-fat', label: 'saturated fat', min: 1, good: 'less' },
  { field: 'sodium', label: 'sodium', min: 0.08, good: 'less' },
  { field: 'energy-kcal', label: 'calories', min: 25, good: 'less' },
  { field: 'fiber', label: 'fiber', min: 1, good: 'more' },
  { field: 'proteins', label: 'protein', min: 2, good: 'more' },
];
const list = (words) => (words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// "Less sugar and sodium. More calories." Says what is worse as well as what is better.
export function describeDifference(from, to) {
  const less = [];
  const more = [];
  for (const { field, label, min } of COMPARED) {
    const a = from?.[`${field}_100g`];
    const b = to?.[`${field}_100g`];
    if (a == null || b == null || a === '' || b === '') continue;
    const change = Number(b) - Number(a);
    if (!(Math.abs(change) >= min && Math.abs(change) >= 0.2 * Math.max(Number(a), Number(b)))) continue;
    (change < 0 ? less : more).push(label);
  }
  // "Fewer calories" reads better on its own.
  const parts = [];
  if (less.length) parts.push(less.length === 1 && less[0] === 'calories' ? 'Fewer calories' : `Less ${list(less.filter((l) => l !== 'calories'))}${less.includes('calories') ? `, fewer calories` : ''}`);
  if (more.length) parts.push(`More ${list(more)}`);
  return parts.length ? `${parts.join('. ')}.` : '';
}

// Picks from search results: really better graded, best grade first, then less processed,
// then most popular. `seen` holds codes and names already shown.
export function pickBetter(products, original, seen, limit = 6) {
  const better = betterGrades(original.grade);
  const gradeOf = (p) => String(p.nutriscore_grade ?? p.nutrition_grades ?? '').toLowerCase();
  return products
    .map((p, order) => ({ p, order, grade: gradeOf(p), nova: Number(p.nova_group) || 4 }))
    .filter(({ p, grade }) => better.includes(grade) && String(p.code) !== original.code && String(p.code).replace(/^0+/, '') !== original.code.replace(/^0+/, ''))
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.nova - b.nova || a.order - b.order)
    .filter(({ p }) => {
      const name = `${p.product_name ?? ''}|${[].concat(p.brands ?? '')[0]}`.toLowerCase();
      if (!p.product_name || seen.has(name) || seen.has(String(p.code))) return false;
      seen.add(name).add(String(p.code));
      return true;
    })
    .slice(0, limit)
    .map(({ p }) => p);
}

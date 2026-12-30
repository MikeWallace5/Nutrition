import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBarcode, expandUpcE, parseProduct, sumEntries, shiftDate, toNumber, listFoods, searchFoods, rememberLooseFoods, parseGrades, needsGrades, mealItems, groupEntries } from '../nutrition.js';

test('barcodes: UPC-A becomes EAN-13, bad check digits are rejected', () => {
  assert.equal(normalizeBarcode('036000291452'), '0036000291452');
  assert.equal(normalizeBarcode('3017620422003'), '3017620422003');
  assert.equal(normalizeBarcode('036000291453'), null);
  assert.equal(normalizeBarcode('hello'), null);
});

test('barcodes: UPC-E expands to its full code', () => {
  assert.equal(expandUpcE('04252614'), '042100005264');
  assert.equal(normalizeBarcode('04252614', 'upc_e'), '0042100005264');
});

test('product: per-serving values and unit conversion', () => {
  const f = parseProduct({
    product_name: 'Crackers', brands: 'Acme, Other', serving_size: '5 crackers (30 g)', serving_quantity: '30',
    nutriments: { 'energy-kcal_serving': 140, sodium_serving: 0.23, sodium_100g: 0.767, 'vitamin-d_serving': 0.000002, fat_100g: 10 },
  }, 'x');
  assert.equal(f.nutrients.calories, 140);
  assert.equal(Math.round(f.nutrients.sodium), 230);
  assert.equal(Math.round(f.nutrients.vitaminD), 2);
  assert.equal(f.nutrients.fat, 3);
  assert.equal(f.nutrients.iron, null);
  assert.equal(f.brand, 'Acme');
});

test('product: falls back to 100 g and to kilojoules', () => {
  const f = parseProduct({ nutriments: { energy_100g: 418.4, proteins_100g: 5 } }, 'x');
  assert.equal(f.serving, '100 g');
  assert.equal(Math.round(f.nutrients.calories), 100);
  assert.equal(f.nutrients.protein, 5);
});

test('totals: multiply by servings and keep unlisted separate from zero', () => {
  const { totals, missing } = sumEntries([
    { servings: 2, food: { nutrients: { calories: 100, iron: null, fat: 0 } } },
    { servings: 0.5, food: { nutrients: { calories: 50, iron: 4, fat: 0 } } },
  ]);
  assert.equal(totals.calories, 225);
  assert.equal(totals.iron, 2);
  assert.equal(missing.iron, 1);
  assert.equal(totals.fat, 0);
  assert.equal(totals.calcium, null);
});

test('dates and number parsing', () => {
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDate('2026-03-08', 1), '2026-03-09');
  assert.equal(toNumber('1,5'), 1.5);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('0'), 0);
});

test('my foods: newest first, with the last amount', () => {
  const oats = { code: '1', name: 'Oats', brand: 'Acme', nutrients: {} };
  const milk = { code: '2', name: 'Milk', nutrients: {} };
  const store = {
    foods: { 1: oats, 2: milk, 3: { code: '3', name: 'Never logged', nutrients: {} } },
    days: {
      '2026-12-29': [{ id: '100-a', food: oats, servings: 1 }, { id: '200-b', food: milk, servings: 1 }],
      '2026-12-28': [{ id: '300-c', food: oats, servings: 2.5 }], // logged later, for an earlier day
    },
  };
  const list = listFoods(store);
  assert.deepEqual(list.map((f) => [f.food.name, f.servings]), [['Oats', 2.5], ['Milk', 1], ['Never logged', 1]]);
  assert.deepEqual(searchFoods(list, 'acme oa').map((f) => f.key), ['1']);
});

test('my foods: hand-entered foods from older logs are remembered once', () => {
  const entry = (id) => ({ id, servings: 1, food: { code: null, name: 'Banana', serving: '1 medium', nutrients: {} } });
  const store = { foods: {}, days: { a: [entry('1-a'), entry('2-b')] } };
  let n = 0;
  assert.equal(rememberLooseFoods(store, () => `own-${++n}`), true);
  assert.deepEqual(Object.keys(store.foods), ['own-1']);
  assert.equal(listFoods(store)[0].at, 2);
  assert.equal(rememberLooseFoods(store, () => 'x'), false);
});

test('grades: only real grades count', () => {
  assert.deepEqual(parseGrades({ nutriscore_grade: 'd', nova_group: 4 }, 5), { nutri: 'd', nova: 4, at: 5 });
  assert.deepEqual(parseGrades({ nutriscore_grade: 'unknown' }, 5), { nutri: null, nova: null, at: 5 });
  assert.deepEqual(parseGrades({ nutriscore_grade: 'not-applicable', nova_group: '1' }, 5), { nutri: null, nova: 1, at: 5 });
  assert.deepEqual(parseGrades(null, 5), { nutri: null, nova: null, at: 5 });
});

test('grades: which saved foods to look up', () => {
  const day = 864e5;
  assert.equal(needsGrades({ id: 'own-1' }), false);
  assert.equal(needsGrades({ code: '1' }), true);
  assert.equal(needsGrades({ code: '1', grades: { nutri: null, nova: 4, at: 0 } }, 10 * day), false);
  assert.equal(needsGrades({ code: '1', grades: { nutri: null, nova: 4, at: 0 } }, 31 * day), true);
  assert.equal(needsGrades({ code: '1', grades: { nutri: 'a', nova: 1, at: 0 } }, 99 * day), false);
});

test('meals: scale by portion and use corrected numbers', () => {
  const old = { code: '1', name: 'Oats', nutrients: { calories: 100 } };
  const fixed = { ...old, nutrients: { calories: 150 } };
  const gone = { id: 'own-1', name: 'Honey', nutrients: { calories: 60 } };
  const meal = { items: [{ food: old, servings: 2 }, { food: gone, servings: 1 }] };
  const { totals } = sumEntries(mealItems(meal, { 1: fixed }, 0.5));
  assert.equal(totals.calories, 180);
});

test('meals: a logged meal is one row, and two of the same meal are two rows', () => {
  const e = (id, log) => ({ id, meal: log && { log, name: 'Breakfast' } });
  const rows = groupEntries([e('1'), e('2', 'a'), e('3', 'a'), e('4'), e('5', 'b')]);
  assert.deepEqual(rows.map((r) => r.entries?.length ?? 0), [0, 2, 0, 1]);
});

test('my foods: an amount eaten in a meal does not replace the usual amount', () => {
  const milk = { code: '1', name: 'Milk', nutrients: {} };
  const store = { foods: { 1: milk }, days: { d: [
    { id: '100-a', food: milk, servings: 1 },
    { id: '200-b', food: milk, servings: 0.25, meal: { log: 'x', name: 'Oatmeal' } },
  ] } };
  assert.equal(listFoods(store)[0].servings, 1);
  assert.equal(listFoods(store)[0].at, 200);
});

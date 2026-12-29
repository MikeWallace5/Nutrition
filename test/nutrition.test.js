import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBarcode, expandUpcE, parseProduct, sumEntries, shiftDate, toNumber } from '../nutrition.js';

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

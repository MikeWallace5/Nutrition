import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchUsda, cleanQuery, parseHits } from '../search.js';

const data = JSON.parse(readFileSync(new URL('../usda.json', import.meta.url)));
const top = (q) => searchUsda(data, q).map((f) => f.name);

test('search: everyday words find the everyday food first', () => {
  const expected = {
    egg: 'Egg, raw', 'scrambled eggs': 'Scrambled egg', milk: 'Whole milk', pasta: 'Pasta, cooked', coffee: 'Coffee, brewed',
    'peanut butter smooth': 'Peanut butter, smooth', ketchup: 'Ketchup', soda: 'Cola', oj: 'Orange juice', pizza: 'Cheese pizza, 14-inch, 1 slice',
    'cooked chicken breast': 'Chicken breast, roasted', 'greek yogurt': 'Greek yogurt, plain, nonfat', pancakes: 'Pancake',
  };
  for (const [q, name] of Object.entries(expected)) assert.equal(top(q)[0], name, q);
  assert.deepEqual(top('zzzz'), []);
  assert.deepEqual(top('of the'), []);
});

test('search: amounts are per serving, and measures are per one', () => {
  const egg = searchUsda(data, 'hard-boiled egg')[0];
  assert.equal(egg.serving, '1 large (50 g)');
  assert.equal(Math.round(egg.nutrients.calories), 78);
  const pb = searchUsda(data, 'peanut butter smooth')[0];
  assert.equal(pb.serving, '2 tbsp (32 g)');
  assert.equal(pb.measures.find((m) => m.name === 'tbsp').grams, 16);
  const yogurt = searchUsda(data, 'greek yogurt')[0];
  assert.equal(yogurt.serving, '100 g');
  assert.deepEqual(yogurt.measures, []);
});

test('search: every food is complete', () => {
  for (const [ndb, name, values] of data.foods) {
    assert.ok(name && values.length === data.keys.length && values[0] >= 0 && values[0] <= 902, ndb);
  }
});

test('search: what is typed cannot become search syntax', () => {
  assert.equal(cleanQuery('  brands:"x" OR (M&M\'s) '), "brands x OR M M's");
});

test('search: reads both kinds of Open Food Facts answer', () => {
  const hits = parseHits({ hits: [
    { code: '3017620422003', product_name: { en: 'Spread' }, brands: ['Acme', 'B'], countries_tags: ['en:france'] },
    { code: '0044000032029', product_name: 'Cookies', brands: 'Oreo,Nabisco', nutriments: { 'energy-kcal_serving': 160 }, nutriscore_grade: 'e', countries_tags: ['en:united-states'] },
    { code: '0044000032029', product_name: 'Duplicate' }, { code: '123', product_name: 'Bad code' }, { code: '12345678' },
  ] });
  assert.deepEqual(hits.map((h) => [h.name, h.brand, h.calories, h.nutri]), [['Cookies', 'Oreo', 160, 'e'], ['Spread', 'Acme', null, null]]);
  assert.equal(parseHits({ products: [{ code: 3017620422003, product_name: 'X' }] }).length, 1);
  assert.deepEqual(parseHits(null), []);
});

test('search: plurals match, lookalikes do not', () => {
  for (const q of ['cookies', 'cookie']) {
    assert.ok(top(q).length > 5);
    assert.ok(searchUsda(data, q, { limit: 500 }).every((f) => /cookie/i.test(f.name)), q);
  }
  assert.ok(top('strawberry').some((n) => /strawberries/i.test(n)));
  assert.ok(top('strawberries').some((n) => /strawberry/i.test(n)));
  assert.equal(top('honey')[0], 'Honey');
});

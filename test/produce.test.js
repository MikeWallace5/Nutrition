import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lookupPlu, searchProduce } from '../produce.js';
import { NUTRIENTS } from '../nutrition.js';

const data = JSON.parse(readFileSync(new URL('../produce.json', import.meta.url)));

test('plu: a banana, by its sticker', () => {
  const { kind, food } = lookupPlu(data, '4011');
  assert.equal(kind, 'food');
  assert.equal(food.name, 'Banana');
  assert.equal(food.serving, '1 medium (118 g)');
  assert.equal(Math.round(food.nutrients.calories), 105);
  assert.equal(Math.round(food.nutrients.potassium), 422);
  assert.deepEqual(NUTRIENTS.map((n) => n.key).filter((k) => food.nutrients[k] === undefined), []);
});

test('plu: size and organic', () => {
  assert.equal(lookupPlu(data, '4129').food.serving, '1 small (158 g)');
  assert.equal(lookupPlu(data, '4131').food.serving, '1 large (236 g)');
  const organic = lookupPlu(data, '94131').food;
  assert.equal(organic.name, 'Fuji apple');
  assert.equal(organic.brand, 'Organic, PLU 94131');
  assert.notEqual(organic.id, lookupPlu(data, '4131').food.id);
});

test('plu: codes without nutrition', () => {
  assert.equal(lookupPlu(data, '3042').kind, 'known');
  assert.equal(lookupPlu(data, '3042').food.name, 'Mangosteen');
  assert.equal(lookupPlu(data, data.store[0]).kind, 'store');
  for (const bad of ['1234', '84011', '99999', '401', 'kiwi']) assert.equal(lookupPlu(data, bad).kind, 'none', bad);
});

test('plu: tricky names go to the right food', () => {
  const name = (c) => lookupPlu(data, c).food?.name;
  assert.equal(name('4763'), 'Delicata squash');
  assert.equal(name('4682'), 'Orange bell pepper');
  assert.equal(name('4128'), 'Pink Lady (Cripps Pink) apple');
  assert.equal(lookupPlu(data, '4232').kind, 'known'); // banana leaves are not bananas
});

test('produce: search by name, singular or plural', () => {
  const first = (q) => searchProduce(data, q)[0]?.name;
  assert.equal(first('banana'), 'Banana');
  assert.equal(first('strawberry'), 'Strawberries');
  assert.equal(first('apple'), 'Apple');
  assert.equal(first('tomatoes'), 'Tomato');
  assert.equal(first('pink lady'), 'Pink Lady (Cripps Pink) apple');
  assert.equal(first('jalapeno'), 'Jalapeño');
  assert.equal(first('zzz'), undefined);
  assert.ok(searchProduce(data, '').length > 150);
});

test('produce: every item is complete and believable', () => {
  for (const food of [...searchProduce(data, ''), ...Object.keys(data.plu).map((c) => lookupPlu(data, c).food)]) {
    const per100 = (food.nutrients.calories / food.servingAmount) * 100;
    assert.ok(food.name && per100 > 5 && per100 < 750, `${food.name} ${per100}`);
  }
});

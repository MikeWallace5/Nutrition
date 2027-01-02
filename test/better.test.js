import test from 'node:test';
import assert from 'node:assert/strict';
import { betterGrades, comparisonCategories, categoryName, searchUrl, describeDifference, pickBetter } from '../better.js';

test('better: grades above this one', () => {
  assert.deepEqual(betterGrades('a'), []);
  assert.deepEqual(betterGrades('c'), ['a', 'b']);
  assert.deepEqual(betterGrades('e'), ['a', 'b', 'c', 'd']);
});

test('better: closest categories first, without the very broad ones', () => {
  const product = { categories_tags: ['en:snacks', 'en:sweet-snacks', 'en:biscuits-and-cakes', 'en:biscuits', 'fr:gateaux', 'en:sandwich-cookies'] };
  assert.deepEqual(comparisonCategories(product), ['en:sandwich-cookies', 'en:biscuits', 'en:biscuits-and-cakes']);
  assert.equal(comparisonCategories({ ...product, compared_to_category: 'en:biscuits' })[0], 'en:biscuits');
  assert.deepEqual(comparisonCategories({ categories_tags: ['en:snacks'] }), []);
  assert.deepEqual(comparisonCategories(null), []);
  assert.equal(categoryName('en:peanut-butters'), 'Peanut butters');
});

test('better: the search asks for better grades sold in the US', () => {
  const q = new URL(searchUrl('en:biscuits', 'd')).searchParams;
  assert.equal(q.get('nutrition_grades_tags'), 'a|b|c');
  assert.equal(q.get('countries_tags'), 'en:united-states');
});

test('better: says what is worse too, and ignores small or unknown differences', () => {
  const from = { sugars_100g: 30, sodium_100g: 0.2, 'energy-kcal_100g': 400, fiber_100g: 2, proteins_100g: 6 };
  assert.equal(describeDifference(from, { sugars_100g: 5, sodium_100g: 0.6, 'energy-kcal_100g': 390, fiber_100g: 9 }), 'Less sugar. More sodium and fiber.');
  assert.equal(describeDifference(from, { 'energy-kcal_100g': 200 }), 'Fewer calories.');
  assert.equal(describeDifference(from, { sugars_100g: 1, 'energy-kcal_100g': 200 }), 'Less sugar, fewer calories.');
  assert.equal(describeDifference(from, { sugars_100g: 29 }), '');
  assert.equal(describeDifference(undefined, undefined), '');
});

test('better: picks are better graded, sorted, and not repeated', () => {
  const p = (code, name, grade, nova) => ({ code, product_name: name, brands: 'X', nutriscore_grade: grade, nova_group: nova });
  const found = [p('1', 'Processed B', 'b', 4), p('2', 'Same grade', 'd', 1), p('3', 'Processed A', 'a', 4), p('4', 'Plain A', 'a', 1),
    p('0099', 'Itself', 'a', 1), p('5', 'plain a', 'a', 1), p('6', '', 'a', 1), p('7', 'Ungraded', 'unknown', 1)];
  const names = pickBetter(found, { code: '99', grade: 'd' }, new Set()).map((x) => x.product_name);
  assert.deepEqual(names, ['Plain A', 'Processed A', 'Processed B']);
});

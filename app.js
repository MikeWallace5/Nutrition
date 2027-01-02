import {
  NUTRIENTS, normalizeBarcode, parseProduct, sumEntries, formatAmount, toNumber, dateKey, shiftDate,
  foodKey, findHandEntered, rememberLooseFoods, listFoods, searchFoods,
  NOVA, parseGrades, needsGrades, mealItems, groupEntries,
} from './nutrition.js';
import { isPlu, lookupPlu, searchProduce } from './produce.js';
import { betterGrades, comparisonCategories, categoryName, searchUrl, describeDifference, pickBetter } from './better.js';
import { searchUsda, cleanQuery, parseHits } from './search.js';

const $ = (id) => document.getElementById(id);
const STORE = 'nutrition.v1';

/* ---------- storage ---------- */

function validStore(s) {
  const okFood = (f) => f && typeof f.name === 'string' && f.nutrients && typeof f.nutrients === 'object';
  return s && typeof s.days === 'object' && s.days && typeof s.foods === 'object' && s.foods
    && Object.values(s.foods).every(okFood)
    && Object.values(s.meals ?? {}).every((m) => m?.id && typeof m.name === 'string' && Array.isArray(m.items)
      && m.items.every((i) => i?.servings > 0 && okFood(i.food)))
    && Object.values(s.days).every((d) => Array.isArray(d) && d.every((e) => e?.id && e.servings > 0 && okFood(e.food)));
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (validStore(s)) return { ...s, meals: s.meals ?? {} };
  } catch { /* first run or unreadable: start empty */ }
  return { days: {}, foods: {}, meals: {} };
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(store));
    return true;
  } catch {
    toast('Couldn’t save. Turn off Private Browsing or free up space.');
    return false;
  }
}
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const newFoodId = () => `own-${newId()}`;
const store = load();
if (rememberLooseFoods(store, newFoodId)) save();
let day = dateKey(new Date());
let lastToday = day;

/* ---------- small helpers ---------- */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
let toastTimer;
// `added` makes it the big blue banner, with the day's new total under the message.
function toast(message, { undo, added = false, detail = '' } = {}) {
  const box = $('toast');
  box.className = '';
  box.replaceChildren(el('div', {},
    el('strong', { textContent: message }),
    ...(detail ? [el('span', { textContent: detail })] : [])));
  if (undo) {
    const button = el('button', { textContent: 'Undo' });
    button.onclick = () => { box.classList.remove('show'); undo(); };
    box.append(button);
  }
  placeToast();
  void box.offsetWidth; // restart the animation when one follows another
  box.classList.add('show', ...(added ? ['added'] : []));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), undo ? 6000 : added ? 4000 : 3000);
}
// Everything outside an open sheet is covered and can't be tapped, so the message goes inside it.
function placeToast() {
  const open = [...document.querySelectorAll('dialog[open]')];
  const under = ['meal-sheet', 'meal-editor']; // other sheets open on top of these
  (open.find((d) => !under.includes(d.id)) ?? open[0] ?? document.body).append($('toast'));
  if ($('toast').showPopover) {
    if ($('toast').matches(':popover-open')) $('toast').hidePopover();
    $('toast').showPopover();
  }
}
// If its sheet closes while the message is up, keep showing it.
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('close', () => {
  if (!d.contains($('toast'))) return;
  $('toast').classList.add('still');
  placeToast();
}));
function dayName(key) {
  const today = dateKey(new Date());
  if (key === today) return 'Today';
  if (key === shiftDate(today, -1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
const plural = (n, word) => `${Number(n.toFixed(2))} ${word}${n === 1 ? '' : 's'}`;

/* ---------- totals ---------- */

const MACROS = [['carbs', 'Carbs'], ['fat', 'Fat'], ['protein', 'Protein']];
const byKey = Object.fromEntries(NUTRIENTS.map((d) => [d.key, d]));

function renderTotals(summary, list, subline, entries) {
  const { totals, missing } = sumEntries(entries);
  const partial = (k) => missing[k] > 0 && totals[k] !== null;
  const show = (def) => (totals[def.key] === null ? '–' : formatAmount(totals[def.key], def.unit) + (partial(def.key) ? '*' : ''));
  const percent = (def) => (def.dv && totals[def.key] !== null ? Math.round((totals[def.key] / def.dv) * 100) : null);

  summary.replaceChildren(el('div', { className: 'group summary' },
    el('div', { className: 'calories' }, el('b', { textContent: show(byKey.calories) }), el('span', { textContent: ' calories' })),
    el('p', { textContent: subline }),
    el('div', { className: 'macros' }, ...MACROS.map(([key, label]) => {
      const fill = el('i');
      fill.style.width = `${Math.min(100, percent(byKey[key]) ?? 0)}%`;
      return el('div', { className: key },
        el('span', { textContent: label }),
        el('b', { textContent: show(byKey[key]) }),
        el('div', { className: 'bar', ariaHidden: 'true' }, fill));
    }))));

  const row = (def) => {
    const pct = percent(def);
    return el('tr', { className: def.sub ? `sub${def.sub}` : '' },
      el('th', { scope: 'row', textContent: def.label }),
      el('td', { textContent: show(def) }),
      el('td', { textContent: pct === null ? '' : `${pct}%` }));
  };
  const head = el('tr', {}, ...['Nutrient', 'Amount', '% daily value'].map((t) => el('th', { scope: 'col', textContent: t })));
  list.replaceChildren(el('div', { className: 'group' },
    el('table', {}, el('thead', {}, head), el('tbody', {}, ...NUTRIENTS.slice(1).map(row)))));
  const notes = [];
  if (NUTRIENTS.some((d) => partial(d.key))) notes.push('* Not every food lists this, so the real total may be higher.');
  if (NUTRIENTS.some((d) => totals[d.key] === null)) notes.push('– Not listed.');
  if (notes.length) list.append(el('p', { className: 'note', textContent: notes.join(' ') }));
}

/* ---------- health grades ---------- */

// Logged foods are copies, so the grade comes from the remembered food when there is one.
const gradesOf = (food) => store.foods[foodKey(food)]?.grades ?? food.grades ?? null;

function gradeBadge(food) {
  const nutri = gradesOf(food)?.nutri;
  return nutri ? [el('img', { className: 'grade', src: `grades/nutriscore-${nutri}.svg`, alt: `Nutri-Score ${nutri.toUpperCase()}` })] : [];
}

function renderGrades(food) {
  const target = $('food-grades');
  if (!food.code) { target.replaceChildren(); return; } // entered by hand: nothing to grade
  const grades = gradesOf(food);
  const none = grades ? 'Not graded' : 'Not checked yet';
  const nutri = grades?.nutri
    ? el('img', { src: `grades/nutriscore-${grades.nutri}-new.svg`, alt: grades.nutri.toUpperCase() })
    : el('span', { className: 'value', textContent: none });
  target.replaceChildren(
    el('div', { className: 'group' },
      el('div', { className: 'row' }, el('span', { textContent: 'Nutri-Score' }), nutri),
      el('div', { className: 'row' },
        el('span', { textContent: 'Processing' }),
        el('span', { className: `value${grades?.nova === 4 ? ' ultra' : ''}`, textContent: grades?.nova ? NOVA[grades.nova] : none })),
      ...(grades?.nutri && betterGrades(grades.nutri).length
        ? [el('button', { className: 'row action', id: 'find-better', textContent: 'Find healthier options', onclick: () => openBetter(food, grades.nutri) })]
        : [])));
  if (grades?.nutri) {
    target.append(el('p', { className: 'note', textContent: 'A is best, E is worst. It mostly rates 100 g of a food, not the amount you eat.'
      + (food.corrected ? ' It uses the database’s numbers, not your corrections.' : '') }));
  }
}

function render() {
  const entries = store.days[day] ?? [];
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  $('day-date').textContent = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const name = dayName(day);
  $('day-name').textContent = /day$/.test(name) ? name : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  $('next-day').disabled = day >= dateKey(new Date());
  renderTotals($('day-summary'), $('day-nutrients'), entries.length ? `${plural(entries.length, 'food')} logged` : 'No foods logged', entries);
  $('food-list').hidden = !entries.length;
  $('empty').hidden = entries.length > 0;
  $('save-as-meal').hidden = entries.filter((e) => !e.meal).length < 2;
  $('food-list').replaceChildren(...groupEntries(entries).map(({ entry, meal, entries: eaten }) => {
    if (meal) return mealRow(meal, eaten);
    const kcal = entry.food.nutrients.calories;
    const button = el('button', { className: 'row disclose' },
      el('span', {},
        el('span', { className: 'n', textContent: entry.food.name }),
        el('span', { textContent: `${plural(entry.servings, 'serving')}, ${entry.food.serving} each` })),
      ...gradeBadge(entry.food),
      el('span', { className: 'c', textContent: kcal == null ? '–' : formatAmount(kcal * entry.servings, ''), ariaLabel: kcal == null ? 'Calories not listed' : `${formatAmount(kcal * entry.servings, '')} calories` }));
    button.onclick = () => openFood(entry.food, entry);
    return swipeToRemove(button, entry.food.name, () => removeEntries([entry], entry.food.name));
  }));
  if ($('meal-sheet').open && shownMeal.log) renderMealSheet();
}
function mealRow(meal, eaten) {
  const { totals } = sumEntries(eaten);
  const kcal = totals.calories === null ? '–' : formatAmount(totals.calories, '');
  const button = el('button', { className: 'row disclose' },
    el('span', {},
      el('span', { className: 'n', textContent: meal.name }),
      el('span', { className: 'clamp', textContent: eaten.map((e) => e.food.name).join(', ') })),
    el('span', { className: 'c', textContent: kcal, ariaLabel: `${kcal} calories` }));
  button.onclick = () => openMeal({ name: meal.name, log: meal.log });
  return swipeToRemove(button, meal.name, () => removeEntries(eaten, meal.name));
}

/* ---------- removing from a day ---------- */

function removeEntries(gone, name) {
  const key = day;
  const before = store.days[key];
  store.days[key] = before.filter((e) => !gone.includes(e));
  const saved = save();
  render();
  if (!saved) return;
  toast(`Removed ${name}`, { undo: () => {
    // Put them back where they were, keeping anything added since.
    const now = store.days[key];
    store.days[key] = [
      ...before.filter((e) => gone.includes(e) || now.includes(e)),
      ...now.filter((e) => !before.includes(e)),
    ];
    save();
    render();
  } });
}

// Wraps a row so swiping left shows Remove. Swiping most of the way removes it at once.
const REMOVE_WIDTH = 96;
let closeSwiped = null; // closes the row that is open now
function swipeToRemove(row, name, onRemove) {
  const remove = el('button', { className: 'swipe-remove', textContent: 'Remove', ariaLabel: `Remove ${name}`, tabIndex: -1, inert: true });
  const li = el('li', { className: 'swipe' }, remove, row);
  let start = null;
  let x = 0;
  let open = false;
  let swiping = false;
  const place = (to) => {
    x = to;
    row.style.translate = to ? `${to}px 0` : '';
    remove.style.width = `${Math.max(REMOVE_WIDTH, -to)}px`;
  };
  const close = () => {
    open = false;
    remove.inert = true;
    place(0);
    if (closeSwiped === close) closeSwiped = null;
  };
  row.addEventListener('touchstart', (e) => {
    if (closeSwiped && closeSwiped !== close) closeSwiped();
    start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, from: x } : null;
    swiping = false;
  }, { passive: true });
  row.addEventListener('touchmove', (e) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!swiping) {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { start = null; return; } // scrolling
      if (Math.abs(dx) < 8) return;
      swiping = true;
      li.classList.add('swiping');
    }
    e.preventDefault();
    place(Math.min(0, start.from + dx));
  }, { passive: false });
  const end = (cancelled) => {
    if (!start || !swiping) { start = null; return; }
    start = null;
    li.classList.remove('swiping');
    if (!cancelled && -x > li.offsetWidth * 0.6) { onRemove(); return; }
    if (cancelled || -x < REMOVE_WIDTH / 2) { close(); return; }
    open = true;
    closeSwiped = close;
    remove.inert = false;
    place(-REMOVE_WIDTH);
  };
  row.addEventListener('touchend', () => end(false));
  row.addEventListener('touchcancel', () => end(true));
  // A tap on an open row closes it instead of opening the food.
  row.addEventListener('click', (e) => {
    if (open || swiping) { e.stopImmediatePropagation(); if (!swiping) close(); swiping = false; }
  }, { capture: true });
  remove.onclick = onRemove;
  return li;
}

/* ---------- amount sheet ---------- */

// { food, entry } being added or edited. While the meal editor is open underneath,
// `entry` is one of the draft's items and saving goes to the draft, not the day.
let current = null;
const forMeal = () => $('meal-editor').open;
const addLabel = () => (day === dateKey(new Date()) ? 'Add to today' : `Add to ${dayName(day)}`);

function lastServings(food) {
  const key = foodKey(food);
  return listFoods(store).find((f) => f.key === key)?.servings ?? 1;
}
function openFood(food, entry = null, servings = entry?.servings ?? lastServings(food)) {
  current = { food, entry };
  $('food-name').textContent = food.name;
  $('food-meta').textContent = [food.brand, `Serving size: ${food.serving}`].filter(Boolean).join('. ')
    + (food.usda ? `. From the USDA entry “${food.usda}”. Weigh only the part you eat.` : '');
  $('amount-unit').replaceChildren(
    el('option', { value: 'servings', textContent: 'servings' }),
    ...(food.servingAmount ? [el('option', { value: 'weight', textContent: food.servingUnit === 'ml' ? 'ml' : 'grams' })] : []),
    ...(food.measures ?? []).map((m, i) => el('option', { value: `m${i}`, textContent: m.name })));
  $('amount').value = Number(servings.toFixed(2));
  lastUnitSize = 1;
  $('save-entry').textContent = entry ? 'Save changes' : forMeal() ? 'Add to meal' : addLabel();
  $('remove').hidden = !entry;
  $('remove').textContent = forMeal() ? 'Remove from this meal' : 'Remove from this day';
  $('forget').hidden = forMeal() || Boolean(entry) || !store.foods[foodKey(food)];
  renderGrades(food);
  previewFood();
  if (!$('food-sheet').open) $('food-sheet').showModal();
  $('food-sheet').scrollTop = 0;
}
// How many servings one of the chosen unit is.
function unitSize() {
  const unit = $('amount-unit').value;
  if (unit === 'servings') return 1;
  const grams = unit === 'weight' ? 1 : current.food.measures[Number(unit.slice(1))].grams;
  return grams / current.food.servingAmount;
}
let lastUnitSize = 1;
function currentServings() {
  const n = toNumber($('amount').value);
  if (!n) return null;
  return n * unitSize();
}
function previewFood() {
  const servings = currentServings();
  $('save-entry').disabled = !servings;
  renderTotals($('food-summary'), $('food-nutrients'), servings ? `For ${plural(servings, 'serving')}` : 'Enter an amount above zero',
    [{ food: current.food, servings: servings ?? 0 }]);
}
function step(direction) {
  const size = $('amount-unit').value === 'weight' ? 10 : 0.5;
  const next = (toNumber($('amount').value) ?? 0) + direction * size;
  $('amount').value = Math.max(size, Number(next.toFixed(2)));
  previewFood();
}
$('less').onclick = () => step(-1);
$('more').onclick = () => step(1);
$('amount').oninput = previewFood;
$('amount').onfocus = (e) => e.target.select();
$('amount-unit').onchange = () => {
  // Keep the same quantity when switching units.
  const n = toNumber($('amount').value) ?? 1;
  $('amount').value = Number(((n * lastUnitSize) / unitSize()).toFixed(2));
  lastUnitSize = unitSize();
  previewFood();
};
function logFood(food, servings, meal) {
  (store.days[day] ??= []).push({ id: newId(), food, servings, ...(meal && { meal }) });
  navigator.storage?.persist?.();
}
$('save-entry').onclick = () => {
  const servings = currentServings();
  if (!servings) return;
  const { food, entry } = current;
  if (!entry) rememberProduce(food);
  if (forMeal()) {
    if (entry) Object.assign(entry, { food, servings });
    else addToDraft(food, servings);
    $('food-sheet').close();
    renderDraft();
    return;
  }
  if (entry) Object.assign(entry, { food, servings });
  else logFood(food, servings);
  const saved = save();
  $('food-sheet').close();
  render();
  if (!saved) return;
  if (entry) toast('Changes saved');
  else sayAdded(food.name);
};
$('remove').onclick = () => {
  if (forMeal()) {
    draft.items = draft.items.filter((i) => i !== current.entry);
    $('food-sheet').close();
    renderDraft();
    return;
  }
  $('food-sheet').close();
  removeEntries([current.entry], current.food.name);
};
$('forget').onclick = () => {
  const { food } = current;
  if (!confirm(`Forget ${food.name}? Days you already logged it keep it.`)) return;
  delete store.foods[foodKey(food)];
  const saved = save();
  $('food-sheet').close();
  if (saved) toast(`Forgot ${food.name}`);
};
$('fix').onclick = () => openForm(current.food, { entry: current.entry, servings: currentServings() ?? undefined, title: 'Correct the numbers' });

/* ---------- entering or correcting a food ---------- */

let formContext = null;
$('nutrient-fields').append(...NUTRIENTS.map((d) => el('label', { className: 'row' },
  d.label + (d.unit ? ` (${d.unit})` : ''), el('input', { name: d.key, inputMode: 'decimal', autocomplete: 'off', placeholder: d.key === 'calories' ? 'Required' : '–' }))));

function openForm(food, { entry = null, servings, title, note = '' }) {
  formContext = { food, entry, servings };
  const form = $('food-form');
  form.reset();
  $('form-title').textContent = title;
  $('form-note').textContent = note;
  $('form-error').textContent = '';
  form.elements.food.value = food.name ?? '';
  form.elements.serving.value = food.serving ?? '';
  form.elements.servingAmount.value = food.servingAmount ?? '';
  for (const { key } of NUTRIENTS) {
    const v = food.nutrients?.[key];
    form.elements[key].value = v == null ? '' : Number(v.toFixed(2));
  }
  $('food-sheet').close();
  $('form-sheet').showModal();
  $('form-sheet').scrollTop = 0;
}
$('food-form').onsubmit = (event) => {
  event.preventDefault();
  const f = event.target.elements;
  const fail = (field, message) => { $('form-error').textContent = message; field.focus(); };
  const numeric = [...NUTRIENTS.map((d) => [d.key, d.label]), ['servingAmount', 'Serving weight']];
  const name = f.food.value.trim();
  if (!name) return fail(f.food, 'Enter a food name.');
  for (const [key, label] of numeric) {
    if (f[key].value.trim() && toNumber(f[key].value) === null) return fail(f[key], `${label} needs to be a number.`);
  }
  if (toNumber(f.calories.value) === null) return fail(f.calories, 'Enter the calories per serving.');

  const { food: old, entry, servings } = formContext;
  const serving = f.serving.value.trim() || '1 serving';
  const food = {
    code: old.code ?? null,
    id: old.code ? null : old.id ?? findHandEntered(store.foods, name, serving)?.id ?? newFoodId(),
    name,
    brand: old.brand ?? '',
    serving,
    servingAmount: toNumber(f.servingAmount.value) || null,
    servingUnit: old.servingUnit ?? 'g',
    nutrients: Object.fromEntries(NUTRIENTS.map((d) => [d.key, toNumber(f[d.key].value)])),
  };
  if (food.code) {
    food.corrected = true;
    const grades = gradesOf(old);
    if (grades) food.grades = grades;
  }
  store.foods[foodKey(food)] = food; // next time uses these numbers
  save();
  $('form-sheet').close();
  openFood(food, entry, servings);
};
$('enter').onclick = () => {
  $('foods-sheet').close();
  openForm({}, { title: 'Enter a food', note: 'It will be saved in My foods.' });
};

/* ---------- keeping sheets steady on iPhone ---------- */

// iOS scrolls the page behind a sheet even with overflow hidden, so pin it in place instead.
let pinnedAt = null;
function syncPage() {
  const open = document.querySelector('dialog[open]');
  if (open && pinnedAt === null) {
    pinnedAt = window.scrollY;
    document.body.classList.add('pinned');
    document.body.style.top = `${-pinnedAt}px`;
  } else if (!open && pinnedAt !== null) {
    const y = pinnedAt;
    pinnedAt = null;
    document.body.classList.remove('pinned');
    document.body.style.top = '';
    window.scrollTo(0, y);
  }
}
const watchOpen = new MutationObserver(syncPage);
document.querySelectorAll('dialog').forEach((d) => watchOpen.observe(d, { attributeFilter: ['open'] }));

// The keyboard covers the page without resizing it. --keyboard lets sheets leave room for it.
function syncKeyboard() {
  const view = window.visualViewport;
  if (!view || view.scale > 1.01) return; // pinch zoom also shrinks the view
  const covered = Math.round(window.innerHeight - view.height);
  const height = covered > 80 ? covered : 0;
  document.documentElement.style.setProperty('--keyboard', `${height}px`);
  if (!height || pinnedAt === null) return;
  window.scrollTo(0, 0); // undo Safari's own shift, now that the sheet fits
  const field = document.activeElement;
  if (field?.matches('input, select') && field.closest('.sheet') && !field.closest('.foods-top')) {
    field.scrollIntoView({ block: 'nearest' });
  }
}
window.visualViewport?.addEventListener('resize', syncKeyboard);

// A sheet too short to scroll would pass the drag on to the page behind it.
document.addEventListener('touchmove', (e) => {
  if (pinnedAt === null || e.touches.length > 1 || !e.cancelable) return;
  const sheet = e.target.closest?.('dialog');
  if (!sheet || sheet.scrollHeight <= sheet.clientHeight) e.preventDefault();
}, { passive: false });

/* ---------- my foods ---------- */

let picking = false; // choosing foods for the meal being edited
let tab = 'foods';

function renderFoods() {
  const meals = tab === 'meals' && !picking;
  $('tab-foods').setAttribute('aria-pressed', String(!meals));
  $('tab-meals').setAttribute('aria-pressed', String(meals));
  $('foods-search').placeholder = meals ? 'Search my meals' : 'Search my foods';
  $('foods-search').ariaLabel = $('foods-search').placeholder;
  $('foods-more').hidden = meals;
  $('new-meal').hidden = !meals;
  if (meals) { renderMeals(); return; }
  const all = listFoods(store);
  const query = $('foods-search').value.trim();
  const found = searchFoods(all, query);
  $('foods-search').hidden = !all.length;
  $('foods-empty').hidden = found.length > 0;
  $('foods-empty').textContent = all.length
    ? `No match for “${query}”.`
    : 'Foods you scan or enter are saved here, so you only have to do it once.';
  $('foods-list').hidden = !found.length;
  $('foods-list').replaceChildren(...found.map(({ food, servings }) => {
    const kcal = food.nutrients.calories;
    const amount = plural(servings, 'serving') + (kcal == null ? '' : `, ${formatAmount(kcal * servings, '')} cal`);
    const pick = el('button', { className: 'pick' },
      el('span', { className: 'n', textContent: food.name }),
      ...(food.brand ? [el('span', { textContent: food.brand })] : []),
      el('span', { textContent: amount }));
    pick.onclick = () => { $('foods-sheet').close(); openFood(food, null, servings); };
    const add = el('button', { className: 'add', textContent: '+', ariaLabel: `Add ${food.name}, ${amount}` });
    add.onclick = () => {
      if (picking) {
        addToDraft(food, servings);
        renderDraft();
        toast(`Added ${food.name}`, { added: true, detail: 'To this meal' });
        return;
      }
      logFood(food, servings);
      if (!save()) { $('foods-status').textContent = 'Couldn’t save. Free up space and try again.'; return; }
      render();
      sayAdded(food.name);
    };
    return el('li', {}, pick, ...gradeBadge(food), add);
  }));
}
$('foods-search').oninput = renderFoods;
function sayAdded(name) {
  const { totals } = sumEntries(store.days[day]);
  toast(`Added ${name}`, { added: true, detail: `${dayName(day)}: ${formatAmount(totals.calories ?? 0, '')} calories` });
}
function sayHowTo() {
  const some = Object.keys(tab === 'meals' && !picking ? store.meals : store.foods).length;
  const where = picking ? ' to the meal' : dayName(day) === 'Today' ? '' : ` for ${dayName(day)}`;
  $('foods-status').textContent = !some ? ''
    : tab === 'meals' && !picking ? `Tap + to log a whole meal${where}, or tap a name to see it.`
      : `Tap + to ${picking ? 'add' : 'log'} the amount shown${where}, or tap a name to change it.`;
}
function openFoods({ pick = false, show = tab, status = '' } = {}) {
  picking = pick;
  tab = show;
  $('foods-title').textContent = pick ? 'Add to meal' : 'My foods';
  $('foods-tabs').hidden = pick;
  $('foods-search').value = '';
  sayHowTo();
  if (status) $('foods-status').textContent = status;
  renderFoods();
  $('foods-sheet').showModal();
  $('foods-sheet').querySelector('[data-close]').blur();
  $('foods-sheet').scrollTop = 0;
}
$('my-foods').onclick = () => openFoods();
for (const name of ['foods', 'meals']) {
  $(`tab-${name}`).onclick = () => {
    tab = name;
    $('foods-search').value = '';
    sayHowTo();
    renderFoods();
    $('foods-sheet').scrollTop = 0;
  };
}

/* ---------- produce ---------- */

let produceData = null;
async function loadProduce() {
  if (!produceData) {
    const response = await fetch('produce.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    produceData = await response.json();
  }
  return produceData;
}

// Browsing produce or everyday foods doesn't fill up My foods; using some does.
function rememberProduce(food) {
  if (food.usda) store.foods[food.id] ??= food;
}

// A search result: tap the name to choose an amount, or + to add the amount shown.
function foodRow(food, sheet, servings = 1) {
  const kcal = food.nutrients.calories;
  const amount = (servings === 1 ? food.serving : plural(servings, 'serving'))
    + (kcal == null ? '' : `, ${formatAmount(kcal * servings, '')} cal`);
  const pick = el('button', { className: 'pick' },
    el('span', { className: 'n', textContent: food.name }),
    ...(food.brand ? [el('span', { textContent: food.brand })] : []),
    el('span', { textContent: amount }));
  pick.onclick = () => { sheet.close(); openFood(food, null, servings); };
  const add = el('button', { className: 'add', textContent: '+', ariaLabel: `Add ${food.name}, ${amount}` });
  add.onclick = () => {
    rememberProduce(food);
    if (forMeal()) {
      addToDraft(food, servings);
      renderDraft();
      toast(`Added ${food.name}`, { added: true, detail: 'To this meal' });
      return;
    }
    logFood(food, servings);
    if (!save()) return; // save() says what went wrong
    render();
    sayAdded(food.name);
  };
  return el('li', {}, pick, ...gradeBadge(food), add);
}

// Opens the lookup, or goes straight to the food when given a code that has one.
async function openProduce(plu = '') {
  $('produce-search').value = plu;
  $('produce-status').textContent = forMeal() ? 'Type the number on the sticker, or a name, to add it to the meal.'
    : 'Type the number on the sticker, or a name.';
  $('produce-list').replaceChildren();
  $('produce-list').hidden = true;
  $('produce-enter').hidden = true;
  $('produce-message').hidden = true;
  $('produce-sheet').showModal();
  $('produce-sheet').querySelector('[data-close]').blur();
  $('produce-sheet').scrollTop = 0;
  try {
    await loadProduce();
  } catch {
    $('produce-message').hidden = false;
    $('produce-message').textContent = 'Couldn’t load the produce list. Check your connection and try again.';
    return;
  }
  if (!$('produce-sheet').open) return;
  renderProduce();
  const found = plu && lookupPlu(produceData, plu);
  if (found && (found.kind === 'food' || store.foods[found.food?.id])) {
    $('produce-sheet').close();
    openFood(store.foods[found.food.id] ?? found.food);
  }
}

let unlisted = null; // a real code we have no nutrition for
function renderProduce() {
  if (!produceData) return;
  const query = $('produce-search').value.trim();
  let foods = [];
  let message = '';
  unlisted = null;
  if (/^\d+$/.test(query)) {
    const found = lookupPlu(produceData, query);
    const saved = found.food && store.foods[found.food.id];
    if (query.length < 4) message = 'PLU numbers have 4 or 5 digits.';
    else if (saved || found.kind === 'food') foods = [saved ?? found.food];
    else if (found.kind === 'known') {
      unlisted = found.food;
      message = `${query} is ${found.food.name}, but the USDA list has no nutrition for it. Enter it once and it’s saved.`;
    } else if (found.kind === 'store') message = `Stores choose what ${query} means, so it can’t be looked up. Try the name instead.`;
    else message = `${query} isn’t a produce number. Check the sticker, or try the name.`;
  } else {
    foods = searchProduce(produceData, query).map((f) => store.foods[f.id] ?? f);
    if (!foods.length) message = `No produce matches “${query}”.`;
  }
  $('produce-enter').hidden = !unlisted;
  $('produce-message').hidden = !message;
  $('produce-message').textContent = message;
  $('produce-list').hidden = !foods.length;
  $('produce-list').replaceChildren(...foods.map((food) => foodRow(food, $('produce-sheet'))));
}
$('produce-search').oninput = () => { $('produce-sheet').scrollTop = 0; renderProduce(); };
$('find-produce').onclick = () => { $('foods-sheet').close(); openProduce(); };
$('produce-enter').onclick = () => {
  const food = unlisted;
  $('produce-sheet').close();
  openForm(food, { title: 'Add this food', note: 'Fill it in once and the same number will find it next time.' });
};

/* ---------- search by name ---------- */

let usdaData = null;
async function loadUsda() {
  if (!usdaData) {
    const response = await fetch('usda.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    usdaData = await response.json();
  }
}

const COMMON_SHOWN = 6;
let showAllCommon = false;
let packagedSearch = 0;
const packagedResults = new Map(); // searches already made this session

async function openFind() {
  $('find-text').value = '';
  $('find-title').textContent = forMeal() ? 'Add to meal' : 'Search';
  $('find-sheet').showModal();
  syncPage(); // before the keyboard opens
  $('find-sheet').scrollTop = 0;
  $('find-text').focus({ preventScroll: true });
  renderFind();
  const loaded = await Promise.allSettled([loadUsda(), loadProduce()]);
  renderFind();
  if (loaded.some((l) => l.status === 'rejected') && $('find-sheet').open) toast('Everyday foods didn’t load. Check your connection.');
}

function findCommon(query) {
  if (isPlu(query)) {
    const found = produceData && lookupPlu(produceData, query);
    return found?.kind === 'food' ? [found.food] : [];
  }
  // Produce has nicer names and portions than the USDA's own entries, so those are left out.
  const produce = produceData ? searchProduce(produceData, query, 40) : [];
  const skip = new Set(produceData?.foods.map((f) => f.usda));
  const usda = usdaData ? searchUsda(usdaData, query, { limit: 40, skip }) : [];
  // Produce goes first when its name starts with the search ("apple"), otherwise after the
  // best matches ("milk" is not mainly about milkweed).
  const starts = query.toLowerCase().slice(0, Math.max(3, query.length - 2));
  const first = produce.filter((f) => f.name.toLowerCase().startsWith(starts)).slice(0, 3);
  const rest = produce.filter((f) => !first.includes(f));
  return [...first, ...usda.slice(0, 4), ...rest, ...usda.slice(4)].slice(0, 40);
}

function renderFind() {
  const query = $('find-text').value.trim();
  const enough = query.length >= 2;
  const fill = (id, rows) => {
    $(id).querySelector('ul').replaceChildren(...rows);
    $(id).querySelector('ul').hidden = !rows.length;
  };

  const mine = enough ? searchFoods(listFoods(store), query).slice(0, 5) : [];
  $('find-mine').hidden = !mine.length;
  fill('find-mine', mine.map(({ food, servings }) => foodRow(food, $('find-sheet'), servings)));

  const have = new Set(mine.map((m) => m.key));
  const common = enough ? findCommon(query).filter((f) => !have.has(f.id)).map((f) => store.foods[f.id] ?? f) : [];
  $('find-common').hidden = !common.length;
  fill('find-common', (showAllCommon ? common : common.slice(0, COMMON_SHOWN)).map((f) => foodRow(f, $('find-sheet'))));
  $('find-more').hidden = showAllCommon || common.length <= COMMON_SHOWN;

  packagedSearch++; // drop results still loading for an older search
  const words = cleanQuery(query);
  const packaged = enough && words && !isPlu(query);
  $('find-packaged').hidden = !packaged;
  $('find-enter').hidden = !enough;
  $('find-status').hidden = true;
  $('find-message').hidden = enough;
  $('find-message').textContent = 'Type a food. Everyday foods appear as you type, and you can also search packaged brands.';
  if (packaged) {
    const hits = packagedResults.get(words.toLowerCase());
    $('find-brands').hidden = Boolean(hits);
    $('find-brands').disabled = false;
    $('find-brands').textContent = `Search brands for “${words}”`;
    fill('find-packaged', []);
    if (hits) showPackaged(hits);
  }
}

function showPackaged(hits) {
  const list = $('find-packaged').querySelector('ul');
  $('find-brands').hidden = true;
  $('find-status').hidden = hits.length > 0;
  $('find-status').textContent = 'No packaged foods found. Try fewer words, or just the brand.';
  list.hidden = !hits.length;
  list.replaceChildren(...hits.map((hit) => {
    const detail = [hit.serving, hit.calories === null ? '' : `${formatAmount(hit.calories, '')} cal`].filter(Boolean).join(', ');
    return packagedRow(hit, detail, $('find-sheet'));
  }));
}
function packagedRow(hit, detail, sheet) {
  const button = el('button', { className: 'row disclose packaged' },
    el('span', { className: 'pick' },
      el('span', { className: 'n', textContent: hit.name }),
      ...(hit.brand ? [el('span', { textContent: hit.brand })] : []),
      ...(detail ? [el('span', { textContent: detail })] : [])),
    ...(hit.nutri ? [el('img', { className: 'grade', src: `grades/nutriscore-${hit.nutri}.svg`, alt: `Nutri-Score ${hit.nutri.toUpperCase()}` })] : []));
  button.onclick = () => choosePackaged(hit, sheet);
  return el('li', {}, button);
}

/* ---------- healthier options ---------- */

const betterResults = new Map(); // already looked up this session
let betterSearch = 0;

async function fetchBetter(food, grade) {
  const product = await fetchProduct(food.code, 'categories_tags,compared_to_category,nutriments');
  const categories = comparisonCategories(product);
  const seen = new Set([food.code, `${food.name}|${food.brand}`.toLowerCase()]);
  const groups = [];
  let count = 0;
  let problem = null;
  // Widen to the next category only when the closest one has little to offer. The
  // database allows 10 searches a minute, and this uses three at most.
  for (const category of categories) {
    try {
      const response = await fetch(searchUrl(category, grade), { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const picks = pickBetter((await response.json()).products ?? [], { code: food.code, grade }, seen);
      if (picks.length) groups.push({ category, picks });
      count += picks.length;
    } catch (error) { problem = error; break; }
    if (count >= 3) break;
  }
  if (problem && !count) throw problem;
  return { groups, nutriments: product?.nutriments, known: categories.length > 0, partial: Boolean(problem) };
}

async function openBetter(food, grade) {
  const mine = ++betterSearch;
  const say = (text) => { $('better-status').textContent = text; };
  $('better-list').replaceChildren();
  $('better-note').textContent = '';
  $('better-retry').hidden = true;
  say(`Looking for foods like ${food.name} with a better grade…`);
  if (!$('better-sheet').open) $('better-sheet').showModal();
  $('better-sheet').scrollTop = 0;
  const key = `${food.code}-${grade}`;
  let found = betterResults.get(key);
  if (!found) {
    try {
      found = await fetchBetter(food, grade);
    } catch {
      if (mine !== betterSearch) return;
      say('Couldn’t reach the food database. Check your connection, or wait a minute and try again.');
      $('better-retry').hidden = false;
      $('better-retry').onclick = () => openBetter(food, grade);
      return;
    }
    if (!found.partial) betterResults.set(key, found);
  }
  if (mine !== betterSearch) return;
  if (!found.groups.length) {
    say(found.known
      ? `No better-graded food of this kind turned up. ${grade.toUpperCase()} may be about as good as it gets here.`
      : 'The database doesn’t say what kind of food this is, so there’s nothing to compare it with.');
    return;
  }
  say(`${food.name} is graded ${grade.toUpperCase()}. These are the same kind of food with a better grade.`);
  $('better-list').replaceChildren(...found.groups.flatMap(({ category, picks }) => [
    el('h3', { className: 'section', textContent: categoryName(category) }),
    el('ul', { className: 'group' }, ...picks.flatMap((p) => parseHits({ products: [p] }).map((hit) =>
      packagedRow(hit, describeDifference(found.nutriments, p.nutriments), $('better-sheet'))))),
  ]));
  $('better-note').textContent = `Differences are per 100 g, compared with ${food.name}. Listed as sold in the US, but your store may not carry them.`;
}
$('better-sheet').addEventListener('close', () => { betterSearch++; });

// Open Food Facts asks for searches only when someone presses a button, not as they type.
const HIT_FIELDS = 'code,product_name,brands,serving_size,nutriments,nutriscore_grade,nutrition_grades,countries_tags,countries';
async function fetchHits(words) {
  const q = encodeURIComponent(words);
  const urls = [
    `https://search.openfoodfacts.org/search?q=${q}&langs=en&page_size=50&boost_phrase=true&fields=${HIT_FIELDS}`,
    // The older search, in case the newer service is down.
    `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=50&fields=${HIT_FIELDS}`,
  ];
  let problem;
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      if (!Array.isArray(json.hits ?? json.products)) throw new Error('Unexpected answer');
      return parseHits(json).slice(0, 25);
    } catch (error) { problem = error; }
  }
  throw problem;
}
async function searchPackaged() {
  const words = cleanQuery($('find-text').value);
  if (words.length < 2 || $('find-packaged').hidden || $('find-brands').hidden || $('find-brands').disabled) return;
  const mine = ++packagedSearch;
  $('find-brands').disabled = true;
  $('find-brands').textContent = 'Searching…';
  let hits;
  try {
    hits = await fetchHits(words);
  } catch {
    if (mine !== packagedSearch) return;
    $('find-brands').disabled = false;
    $('find-brands').textContent = 'Try again';
    $('find-status').hidden = false;
    $('find-status').textContent = 'Couldn’t search packaged foods. Check your connection, or wait a minute and try again.';
    return;
  }
  packagedResults.set(words.toLowerCase(), hits);
  if (mine === packagedSearch) showPackaged(hits);
}

let choosing = false;
async function choosePackaged(hit, sheet = $('find-sheet')) {
  if (choosing) return;
  choosing = true;
  const mine = packagedSearch;
  toast(`Getting ${hit.name}…`);
  try {
    const code = normalizeBarcode(hit.code) ?? hit.code;
    const food = await fetchFood(code);
    if (mine !== packagedSearch || !sheet.open) return;
    $('toast').classList.remove('show');
    sheet.close();
    useFound(food ?? { code, name: hit.name, brand: hit.brand }, code);
  } catch {
    if (sheet.open) toast('Couldn’t get that food. Check your connection and try again.');
  } finally {
    choosing = false;
  }
}

$('find').onclick = openFind;
$('find-text').oninput = () => { showAllCommon = false; $('find-sheet').scrollTop = 0; renderFind(); };
$('find-form').onsubmit = (event) => {
  event.preventDefault();
  $('find-text').blur();
  searchPackaged();
};
$('find-more').onclick = () => { showAllCommon = true; renderFind(); };
$('find-brands').onclick = searchPackaged;
$('find-enter').onclick = () => {
  const name = $('find-text').value.trim();
  $('find-sheet').close();
  openForm({ name }, { title: 'Enter a food', note: 'It will be saved in My foods.' });
};

/* ---------- meals ---------- */

function renderMeals() {
  const all = Object.values(store.meals).sort((a, b) => a.name.localeCompare(b.name));
  const query = $('foods-search').value.trim();
  const found = searchFoods(all.map((meal) => ({ meal, food: meal })), query);
  $('foods-search').hidden = !all.length;
  $('foods-empty').hidden = found.length > 0;
  $('foods-empty').textContent = all.length
    ? `No match for “${query}”.`
    : 'Combine foods you eat together into a meal, then log them all at once.';
  $('foods-list').hidden = !found.length;
  $('foods-list').replaceChildren(...found.map(({ meal }) => {
    const items = mealItems(meal, store.foods);
    const { totals } = sumEntries(items);
    const amount = plural(items.length, 'food') + (totals.calories === null ? '' : `, ${formatAmount(totals.calories, '')} cal`);
    const pick = el('button', { className: 'pick' },
      el('span', { className: 'n', textContent: meal.name }),
      el('span', { className: 'clamp', textContent: items.map((i) => i.food.name).join(', ') }),
      el('span', { textContent: amount }));
    pick.onclick = () => { $('foods-sheet').close(); openMeal({ meal }); };
    const add = el('button', { className: 'add', textContent: '+', ariaLabel: `Add ${meal.name}, ${amount}` });
    add.onclick = () => {
      if (!logMeal(meal, 1)) { $('foods-status').textContent = 'Couldn’t save. Free up space and try again.'; return; }
      sayAdded(meal.name);
    };
    return el('li', {}, pick, add);
  }));
}

function logMeal(meal, portion) {
  const tag = { log: newId(), name: meal.name };
  for (const { food, servings } of mealItems(meal, store.foods, portion)) logFood(food, servings, tag);
  const saved = save();
  render();
  return saved;
}

// Shows a saved meal ({ meal }) ready to log, or one already logged on this day ({ name, log }).
let shownMeal = {};
function openMeal(shown) {
  shownMeal = shown;
  $('portion').value = 1;
  renderMealSheet();
  $('meal-sheet').showModal();
  $('meal-sheet').scrollTop = 0;
}
function renderMealSheet() {
  const { meal, log } = shownMeal;
  const portion = toNumber($('portion').value);
  const items = log
    ? (store.days[day] ?? []).filter((e) => e.meal?.log === log)
    : mealItems(meal, store.foods, portion ?? 0);
  if (!items.length) { $('meal-sheet').close(); return; }
  $('meal-name').textContent = log ? shownMeal.name : meal.name;
  $('meal-log').hidden = Boolean(log);
  $('edit-meal').hidden = Boolean(log);
  $('delete-meal').hidden = Boolean(log);
  $('remove-meal').hidden = !log;
  $('log-meal').textContent = addLabel();
  $('log-meal').disabled = !portion;
  renderTotals($('meal-summary'), $('meal-nutrients'), plural(items.length, 'food'), items);
  $('meal-items').replaceChildren(...items.map((item) => {
    const kcal = item.food.nutrients.calories;
    const parts = [
      el('span', {},
        el('span', { className: 'n', textContent: item.food.name }),
        el('span', { textContent: `${plural(item.servings, 'serving')}, ${item.food.serving} each` })),
      ...gradeBadge(item.food),
      el('span', { className: 'c', textContent: kcal == null ? '–' : formatAmount(kcal * item.servings, '') }),
    ];
    if (!log) return el('li', {}, el('div', { className: 'row' }, ...parts));
    const button = el('button', { className: 'row disclose' }, ...parts);
    button.onclick = () => openFood(item.food, item);
    return swipeToRemove(button, item.food.name, () => removeEntries([item], item.food.name));
  }));
}
$('portion').oninput = renderMealSheet;
$('portion').onfocus = (e) => e.target.select();
const stepPortion = (by) => {
  $('portion').value = Math.max(0.5, Number(((toNumber($('portion').value) ?? 0) + by).toFixed(2)));
  renderMealSheet();
};
$('portion-less').onclick = () => stepPortion(-0.5);
$('portion-more').onclick = () => stepPortion(0.5);
$('log-meal').onclick = () => {
  const portion = toNumber($('portion').value);
  if (!portion) return;
  const saved = logMeal(shownMeal.meal, portion);
  $('meal-sheet').close();
  if (saved) sayAdded(shownMeal.meal.name);
};
$('remove-meal').onclick = () => {
  const { name, log } = shownMeal;
  $('meal-sheet').close();
  removeEntries(store.days[day].filter((e) => e.meal?.log === log), name);
};
$('delete-meal').onclick = () => {
  const { meal } = shownMeal;
  if (!confirm(`Delete ${meal.name}? Days you already logged it keep it.`)) return;
  delete store.meals[meal.id];
  const saved = save();
  $('meal-sheet').close();
  if (saved) toast(`Deleted ${meal.name}`);
};
$('edit-meal').onclick = () => {
  $('meal-sheet').close();
  openEditor(shownMeal.meal);
};

/* ---------- building a meal ---------- */

let draft = null; // { id, items }, a copy until it is saved
let draftStart = '';
const draftState = () => JSON.stringify([$('draft-name').value.trim(), draft.items.map((i) => [foodKey(i.food), i.servings])]);

function openEditor({ id = null, name = '', items = [] }) {
  draft = { id, items: [] };
  for (const { food, servings } of mealItems({ items }, store.foods)) addToDraft(food, servings);
  $('editor-title').textContent = id ? 'Edit meal' : 'New meal';
  $('draft-name').value = name;
  $('draft-error').textContent = '';
  draftStart = draftState();
  renderDraft();
  $('meal-editor').showModal();
  $('meal-editor').querySelector('[data-close]').blur();
  $('meal-editor').scrollTop = 0;
}
function addToDraft(food, servings) {
  const same = draft.items.find((i) => foodKey(i.food) === foodKey(food));
  if (same) Object.assign(same, { food, servings: same.servings + servings });
  else draft.items.push({ food, servings });
}
function renderDraft() {
  $('draft-items').hidden = !draft.items.length;
  $('draft-items').replaceChildren(...draft.items.map((item) => {
    const remove = el('button', { className: 'minus', ariaLabel: `Remove ${item.food.name}` });
    remove.onclick = () => { draft.items = draft.items.filter((i) => i !== item); renderDraft(); };
    const kcal = item.food.nutrients.calories;
    const edit = el('button', { className: 'row disclose' },
      el('span', {},
        el('span', { className: 'n', textContent: item.food.name }),
        el('span', { textContent: `${plural(item.servings, 'serving')}, ${item.food.serving} each` })),
      el('span', { className: 'c', textContent: kcal == null ? '–' : formatAmount(kcal * item.servings, '') }));
    edit.onclick = () => openFood(item.food, item);
    return el('li', {}, remove, edit);
  }));
  const { totals } = sumEntries(draft.items);
  $('draft-total').textContent = draft.items.length
    ? `${plural(draft.items.length, 'food')}, ${formatAmount(totals.calories ?? 0, '')} calories in all.`
    : 'Add the foods that make up this meal.';
  if (draft.items.length) $('draft-error').textContent = '';
}
$('draft-scan').onclick = () => $('scan').click();
$('draft-find').onclick = openFind;
$('draft-produce').onclick = () => openProduce();
$('draft-pick').onclick = () => openFoods({ pick: true });
$('new-meal').onclick = () => { $('foods-sheet').close(); openEditor({}); };
$('save-as-meal').onclick = () => openEditor({ items: store.days[day].filter((e) => !e.meal) });
$('save-meal').onclick = () => {
  const name = $('draft-name').value.trim();
  if (!name) { $('draft-error').textContent = 'Give the meal a name.'; $('draft-name').focus(); return; }
  if (!draft.items.length) { $('draft-error').textContent = 'Add at least one food.'; return; }
  const id = draft.id ?? `meal-${newId()}`;
  store.meals[id] = { id, name, items: draft.items };
  const saved = save();
  $('meal-editor').close();
  openFoods({ show: 'meals', status: saved ? `Saved ${name}. Tap + to log it.` : 'Couldn’t save. Free up space and try again.' });
};

/* ---------- looking up a barcode ---------- */

const FIELDS = 'code,product_name,product_name_en,brands,serving_size,serving_quantity,serving_quantity_unit,nutriments,nutriscore_grade,nova_group';

async function fetchProduct(code, fields) {
  const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${fields}`,
    { signal: AbortSignal.timeout(15000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return data.status === 1 && data.product ? data.product : null;
}
async function fetchFood(code) {
  if (store.foods[code]) return store.foods[code];
  const product = await fetchProduct(code, FIELDS);
  return product && parseProduct(product, code);
}

// Fetch grades for foods saved without one. Slow on purpose: the database allows
// 15 lookups a minute, and this leaves room for scanning.
let grading = false;
async function fillInGrades() {
  if (grading) return;
  grading = true;
  try {
    for (const { key, food } of listFoods(store).filter((f) => needsGrades(f.food))) {
      if (document.hidden) break;
      const grades = parseGrades(await fetchProduct(food.code, 'nutriscore_grade,nova_group'));
      const saved = store.foods[key]; // may have been corrected or forgotten meanwhile
      if (saved) {
        saved.grades = grades;
        save();
        render();
        if ($('foods-sheet').open) renderFoods();
        if ($('food-sheet').open && foodKey(current.food) === key) renderGrades(current.food);
      }
      await new Promise((r) => setTimeout(r, 6000));
    }
  } catch { /* offline or busy: try again next time the app opens */ }
  grading = false;
}

let lookup = 0;
async function lookUp(code) {
  const id = ++lookup;
  scanning = false;
  $('scan-status').textContent = `Looking up ${code}…`;
  let food;
  try {
    food = await fetchFood(code);
  } catch {
    if (id !== lookup) return;
    $('scan-status').textContent = 'Couldn’t reach the food database. Check your connection and scan again.';
    lastCode = '';
    scanning = true;
    return;
  }
  if (id !== lookup) return; // cancelled while loading
  $('scanner').close();
  useFound(food, code);
}

// Opens a looked-up food, or the form when there are gaps to fill in.
function useFound(food, code) {
  if (food?.name && food.nutrients && food.nutrients.calories !== null) {
    store.foods[code] = food;
    save();
    openFood(food);
  } else {
    openForm(food ?? { code }, {
      title: food?.name ? 'Finish this food' : 'Add this food',
      note: food
        ? 'The database has this product, but its nutrition is incomplete. Fill it in once and the next scan will use it.'
        : 'This barcode isn’t in the database yet. Fill it in once and the next scan will use it.',
    });
  }
}

/* ---------- camera ---------- */

const { BarcodeDetector, prepareZXingModule } = window.BarcodeDetectionAPI;
prepareZXingModule({
  overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', document.baseURI).href : prefix + path) },
});
const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });

let stream = null;
let scanning = false;
let session = 0;
let lastCode = '';

$('scan').onclick = async () => {
  const mine = ++session;
  const status = $('scan-status');
  lookup++;
  lastCode = '';
  $('code').value = '';
  $('torch').hidden = true;
  status.textContent = 'Starting the camera…';
  $('scanner').showModal();
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'The camera only works on a secure (https) page. Type the number instead.';
    return;
  }
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    if (mine !== session) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s;
    $('video').srcObject = s;
    await $('video').play();
  } catch (error) {
    if (mine !== session) return;
    status.textContent = error.name === 'NotAllowedError'
      ? 'Camera access is off. Allow it for this site in Settings, or type the number.'
      : 'The camera didn’t start. Close other apps using it, or type the number.';
    return;
  }
  if (mine !== session) return;
  $('torch').hidden = !stream.getVideoTracks()[0].getCapabilities?.().torch;
  $('torch').setAttribute('aria-pressed', 'false');
  status.textContent = 'Hold the barcode in the box, about 8 inches away.';
  scanning = true;
  scanLoop(mine);
};

async function scanLoop(mine) {
  let failures = 0;
  while (mine === session) {
    if (scanning && $('video').readyState >= 2) {
      try {
        const results = await detector.detect($('video'));
        failures = 0;
        if (mine !== session) return;
        const code = results.map((r) => normalizeBarcode(r.rawValue, r.format)).find(Boolean);
        // Two matching reads in a row guard against a blurry misread.
        if (code && code === lastCode && scanning) lookUp(code);
        else if (code) lastCode = code;
      } catch (error) {
        console.error(error);
        if (++failures === 5) {
          $('scan-status').textContent = 'The scanner didn’t load. Check your connection, or type the number.';
          return;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}
$('scanner').addEventListener('close', () => {
  session++;
  lookup++;
  scanning = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('video').srcObject = null;
});
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try {
    await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] });
    $('torch').setAttribute('aria-pressed', String(on));
  } catch { $('torch').hidden = true; }
};
$('code-form').onsubmit = (event) => {
  event.preventDefault();
  if (isPlu($('code').value)) {
    const plu = $('code').value;
    $('scanner').close();
    openProduce(plu);
    return;
  }
  const code = normalizeBarcode($('code').value);
  if (code) { $('code').blur(); lookUp(code); }
  else $('scan-status').textContent = 'That number doesn’t check out. Include every digit, even the small ones at each end.';
};

/* ---------- days, backup, startup ---------- */

document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => dismiss(b.closest('dialog')); });
// Closing the meal editor with unsaved changes asks first.
function dismiss(dialog) {
  if (dialog.id === 'meal-editor' && draftState() !== draftStart && !confirm('Discard your changes to this meal?')) return;
  dialog.close();
}
$('meal-editor').addEventListener('cancel', (e) => { e.preventDefault(); dismiss($('meal-editor')); });

// Pull a sheet down by its top to close it.
document.querySelectorAll('.sheet').forEach((sheet) => {
  let start = null;
  let moved = 0;
  const end = (closing) => {
    if (start === null) return;
    start = null;
    sheet.classList.remove('dragging');
    sheet.style.translate = '';
    if (closing) dismiss(sheet);
  };
  sheet.addEventListener('touchstart', (e) => {
    const top = e.touches[0].clientY - sheet.getBoundingClientRect().top;
    if (e.touches.length > 1 || top > 72 || sheet.scrollTop > 0 || e.target.closest('button, input')) return;
    start = e.touches[0].clientY;
    moved = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (start === null) return;
    e.preventDefault();
    moved = Math.max(0, e.touches[0].clientY - start);
    sheet.classList.add('dragging');
    sheet.style.translate = `0 ${moved}px`;
  }, { passive: false });
  sheet.addEventListener('touchend', () => end(moved > 110));
  sheet.addEventListener('touchcancel', () => end(false));
  // Tapping the dimmed area closes the lists, but never a form someone is filling in.
  if (!['form-sheet', 'meal-editor'].includes(sheet.id)) {
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close();
    });
  }
});
$('prev-day').onclick = () => { day = shiftDate(day, -1); render(); };
$('next-day').onclick = () => { day = shiftDate(day, 1); render(); };

// Left open overnight: move on to the new day, unless something is mid-entry.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if ($('scanner').open) $('scanner').close(); return; }
  fillInGrades();
  const today = dateKey(new Date());
  if (today !== lastToday && !document.querySelector('dialog[open]')) {
    if (day === lastToday) day = today;
    lastToday = today;
    render();
  }
});

$('export').onclick = async () => {
  const file = new File([JSON.stringify(store, null, 2)], `nutrition-backup-${dateKey(new Date())}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$('import').onchange = async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (!validStore(data)) return toast('That file isn’t a Nutrition backup.');
  // Merge, so restoring never wipes what is already here.
  for (const [key, entries] of Object.entries(data.days)) {
    const have = new Set((store.days[key] ?? []).map((e) => e.id));
    store.days[key] = [...(store.days[key] ?? []), ...entries.filter((e) => !have.has(e.id))];
  }
  store.foods = { ...data.foods, ...store.foods };
  store.meals = { ...data.meals, ...store.meals };
  rememberLooseFoods(store, newFoodId);
  if (save()) toast('Backup restored');
  render();
  fillInGrades();
};

render();
fillInGrades();

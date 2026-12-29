import {
  NUTRIENTS, normalizeBarcode, parseProduct, sumEntries, formatAmount, toNumber, dateKey, shiftDate,
  foodKey, findHandEntered, rememberLooseFoods, listFoods, searchFoods,
  NOVA, parseGrades, needsGrades,
} from './nutrition.js';

const $ = (id) => document.getElementById(id);
const STORE = 'nutrition.v1';

/* ---------- storage ---------- */

function validStore(s) {
  const okFood = (f) => f && typeof f.name === 'string' && f.nutrients && typeof f.nutrients === 'object';
  return s && typeof s.days === 'object' && s.days && typeof s.foods === 'object' && s.foods
    && Object.values(s.foods).every(okFood)
    && Object.values(s.days).every((d) => Array.isArray(d) && d.every((e) => e?.id && e.servings > 0 && okFood(e.food)));
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (validStore(s)) return s;
  } catch { /* first run or unreadable: start empty */ }
  return { days: {}, foods: {} };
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
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3000);
}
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
        el('span', { className: `value${grades?.nova === 4 ? ' ultra' : ''}`, textContent: grades?.nova ? NOVA[grades.nova] : none }))));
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
  $('food-list').replaceChildren(...entries.map((entry) => {
    const kcal = entry.food.nutrients.calories;
    const button = el('button', { className: 'row disclose' },
      el('span', {},
        el('span', { className: 'n', textContent: entry.food.name }),
        el('span', { textContent: `${plural(entry.servings, 'serving')}, ${entry.food.serving} each` })),
      ...gradeBadge(entry.food),
      el('span', { className: 'c', textContent: kcal == null ? '–' : formatAmount(kcal * entry.servings, ''), ariaLabel: kcal == null ? 'Calories not listed' : `${formatAmount(kcal * entry.servings, '')} calories` }));
    button.onclick = () => openFood(entry.food, entry);
    return el('li', {}, button);
  }));
}

/* ---------- amount sheet ---------- */

let current = null; // { food, entry } being added or edited

function lastServings(food) {
  const key = foodKey(food);
  return listFoods(store).find((f) => f.key === key)?.servings ?? 1;
}
function openFood(food, entry = null, servings = entry?.servings ?? lastServings(food)) {
  current = { food, entry };
  $('food-name').textContent = food.name;
  $('food-meta').textContent = [food.brand, `Serving size: ${food.serving}`].filter(Boolean).join('. ');
  $('amount-unit').replaceChildren(
    el('option', { value: 'servings', textContent: 'servings' }),
    ...(food.servingAmount ? [el('option', { value: 'weight', textContent: food.servingUnit === 'ml' ? 'ml' : 'grams' })] : []));
  $('amount').value = Number(servings.toFixed(2));
  $('save-entry').textContent = entry ? 'Save changes' : day === dateKey(new Date()) ? 'Add to today' : `Add to ${dayName(day)}`;
  $('remove').hidden = !entry;
  $('forget').hidden = Boolean(entry) || !store.foods[foodKey(food)];
  renderGrades(food);
  previewFood();
  if (!$('food-sheet').open) $('food-sheet').showModal();
  $('food-sheet').scrollTop = 0;
}
function currentServings() {
  const n = toNumber($('amount').value);
  if (!n) return null;
  return $('amount-unit').value === 'weight' ? n / current.food.servingAmount : n;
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
  const per = current.food.servingAmount;
  $('amount').value = Number(($('amount-unit').value === 'weight' ? n * per : n / per).toFixed(2));
  previewFood();
};
function logFood(food, servings) {
  (store.days[day] ??= []).push({ id: newId(), food, servings });
  navigator.storage?.persist?.();
}
$('save-entry').onclick = () => {
  const servings = currentServings();
  if (!servings) return;
  const { food, entry } = current;
  if (entry) Object.assign(entry, { food, servings });
  else logFood(food, servings);
  const saved = save();
  $('food-sheet').close();
  render();
  if (saved) toast(entry ? 'Changes saved' : `Added ${food.name}`);
};
$('remove').onclick = () => {
  store.days[day] = store.days[day].filter((e) => e !== current.entry);
  const saved = save();
  $('food-sheet').close();
  render();
  if (saved) toast(`Removed ${current.food.name}`);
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
  form.elements.name.value = food.name ?? '';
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
  const name = f.name.value.trim();
  if (!name) return fail(f.name, 'Enter a food name.');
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

/* ---------- my foods ---------- */

function renderFoods() {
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
      logFood(food, servings);
      if (!save()) { $('foods-status').textContent = 'Couldn’t save. Free up space and try again.'; return; }
      render();
      const { totals } = sumEntries(store.days[day]);
      $('foods-status').textContent = `Added ${food.name}. ${dayName(day)}: ${formatAmount(totals.calories ?? 0, '')} calories.`;
    };
    return el('li', {}, pick, ...gradeBadge(food), add);
  }));
}
$('foods-search').oninput = renderFoods;
$('my-foods').onclick = () => {
  $('foods-search').value = '';
  $('foods-status').textContent = Object.keys(store.foods).length
    ? `Tap + to log the amount shown${dayName(day) === 'Today' ? '' : ` for ${dayName(day)}`}, or tap a name to change it.`
    : '';
  renderFoods();
  $('foods-sheet').showModal();
  $('foods-title').parentElement.querySelector('button').blur();
  $('foods-sheet').scrollTop = 0;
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
  if (food?.name && food.nutrients.calories !== null) {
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
  const code = normalizeBarcode($('code').value);
  if (code) { $('code').blur(); lookUp(code); }
  else $('scan-status').textContent = 'That number doesn’t check out. Include every digit, even the small ones at each end.';
};

/* ---------- days, backup, startup ---------- */

document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

// Pull a sheet down by its top to close it.
document.querySelectorAll('.sheet').forEach((sheet) => {
  let start = null;
  let moved = 0;
  const end = (closing) => {
    if (start === null) return;
    start = null;
    sheet.classList.remove('dragging');
    sheet.style.translate = '';
    if (closing) sheet.close();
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
  if (sheet.id !== 'form-sheet') {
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
  rememberLooseFoods(store, newFoodId);
  if (save()) toast('Backup restored');
  render();
  fillInGrades();
};

render();
fillInGrades();

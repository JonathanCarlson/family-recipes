import {openBook} from './seal.mjs?v=share2';

const $ = id => document.getElementById(id);
function element(tag, label, cls) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  if (cls) node.className = cls;
  return node;
}
function button(label, fn, cls = 'quiet') {
  const node = element('button', label, cls);
  node.type = 'button';
  node.addEventListener('click', fn);
  return node;
}
// Capitals, spaces and punctuation don't matter in the family passphrase. Must match pack.mjs in the Windows publisher.
const foldPhrase = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
const fold = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
const chapters = () => [...new Set(entries.map(r => r.category))].sort((a,b) => a.localeCompare(b));
let entries = [], matches = [], selected = '', recipeButton = null, unlocking = false, lockRevision = 0;
let currentKey = '';
const RC = globalThis.RecipeCore;
// Stay unlocked on this device until someone presses "Lock book" (same trust as the saved unlock bookmark).
const REMEMBER = 'family-recipes:unlock-key';
const remember = key => { try { localStorage.setItem(REMEMBER, key); } catch {} };
const forget = () => { try { localStorage.removeItem(REMEMBER); } catch {} };
const remembered = () => { try { return localStorage.getItem(REMEMBER) || ''; } catch { return ''; } };
// Answers to "how many does it make?" live only in memory, so no recipe text is ever stored on the device.
let makesMemory = new Map();
const fmt = n => RC.fmtNum(n);

function show(screen) {
  for (const id of ['cover','library','reading']) $(id).hidden = id !== screen;
  $(screen).classList.remove('arrival');
  if (screen !== 'cover') $(screen).classList.add('arrival');
}
function focusTop(node) {
  node.tabIndex = -1;
  node.focus({preventScroll:true});
  window.scrollTo(0,0);
}
function loadIndex(recipes) {
  entries = recipes.sort((a,b) => a.title.localeCompare(b.title)).map((r,i) => ({
    ...r, number: i + 1,
    searchable: fold([r.title, r.category, r.mainIngredient, ...r.tags, ...(r.variants || []).map(v => v.name),
      ...RC.allLines(r).filter(l => l.k === 'ingredient').map(l => l.t)].join(' ')),
  }));
  for (const [value,label] of [['','All chapters'],...chapters().map(c => [c,c])]) {
    const option = element('option',label);
    option.value = value;
    $('chapter').append(option);
    const tab = button(label, () => { selected = value; renderIndex(); }, '');
    tab.dataset.chapter = value;
    $('tabs').append(tab);
  }
  show('library');
  $('bookmark').hidden = false;
  $('lock').hidden = false;
  renderIndex();
  focusTop($('index-title'));
}
function renderIndex() {
  $('chapter').value = selected;
  for (const tab of $('tabs').children) tab.setAttribute('aria-current',String(tab.dataset.chapter === selected));
  const terms = fold($('search').value).trim().split(/\s+/).filter(Boolean);
  matches = entries.filter(r => (!selected || r.category === selected) && terms.every(t => r.searchable.includes(t)));
  $('matches').textContent = matches.length
    ? `${matches.length} ${matches.length === 1 ? 'recipe' : 'recipes'}`
    : 'No recipes found. Try a different search or chapter.';
  $('surprise').disabled = matches.length === 0;
  $('results').replaceChildren(...matches.map(r => {
    const entry = element('li');
    const row = button(undefined, () => { recipeButton = row; openRecipe(r); }, 'row');
    const copy = element('span');
    copy.append(element('strong',r.title,'row-title'),element('small',[r.category,r.cookTime,
      r.variants ? `${r.variants.length} versions` : ''].filter(Boolean).join(' · ')));
    const number = element('span',String(r.number).padStart(2,'0'),'row-no');
    const arrow = element('span','↗');
    number.ariaHidden = arrow.ariaHidden = 'true';
    row.append(number,copy,arrow);
    entry.append(row);
    return entry;
  }));
}
function closeRecipe() {
  $('reading').replaceChildren();
  show('library');
  if (recipeButton?.isConnected) recipeButton.focus();
  else focusTop($('index-title'));
  recipeButton = null;
}
function scaledText(line, factor) {
  // A line with changed amounts highlighted, built from text nodes only.
  const frag = document.createDocumentFragment();
  if (!line.segs || factor === 1) { frag.append(line.t); return frag; }
  for (const sg of line.segs) frag.append('t' in sg ? sg.t : element('mark', sg.out, 'changed'));
  return frag;
}
function openRecipe(recipe, opts = {}) {
  const vi = recipe.variants ? Math.min(opts.vi || 0, recipe.variants.length - 1) : 0;
  const makes = makesMemory.get(`${recipe.title}#${vi}`);
  let v;
  try { v = RC.view(recipe, opts.servings, opts.scale, vi, makes); }
  catch { v = RC.view(recipe, null, null, vi, makes); }
  const checked = opts.checked || new Map();
  const ticks = checked.get(vi) || new Set();
  checked.set(vi, ticks);
  const again = (next, focusId) => {
    openRecipe(recipe, {vi, servings: opts.servings, scale: opts.scale, checked, cooking: !cook.hidden, step: active, ...next, keepScroll: true});
    const target = focusId && $(focusId);
    if (target) target.focus({preventScroll: true});
  };

  const page = $('reading');
  const title = element('h1',recipe.title);
  const controls = element('div',undefined,'recipe-tools');
  controls.append(button('← Recipe index',closeRecipe));
  page.replaceChildren(controls,title);
  const metadata = [recipe.category,recipe.cookTime].filter(Boolean);
  if (metadata.length) page.append(element('p',metadata.join(' · '),'metadata'));
  if (recipe.description) page.append(element('p',recipe.description,'summary'));

  if (recipe.variants) {
    const box = element('section',undefined,'versions');
    box.setAttribute('aria-label','Versions of this recipe');
    box.append(element('h2',`${recipe.variants.length} versions of this recipe`,'versions-title'));
    const tabs = element('div',undefined,'version-tabs');
    recipe.variants.forEach((x,i) => {
      const tab = button(undefined, () => again({vi: i, servings: null, scale: opts.scale}, `version-${i}`), 'version');
      tab.id = `version-${i}`;
      tab.setAttribute('aria-pressed', String(i === vi));
      const words = element('span');
      words.append(element('strong', x.name), ...(x.note ? [element('small', x.note)] : []));
      tab.append(element('span', String.fromCharCode(65 + i), 'version-letter'), words);
      tabs.append(tab);
    });
    box.append(tabs);
    page.append(box);
  }

  const amounts = v.lines.filter(l => l.k === 'ingredient' && l.t.trim()).length;
  if (amounts) {
    const panel = element('section',undefined,'amounts');
    panel.setAttribute('aria-label','How much to make');
    const base = v.baseServings, label = v.servingsLabel || 'servings';
    const row = element('div',undefined,'amount-row');
    const stepper = element('div',undefined,'stepper');
    const field = element('input');
    field.type = 'number'; field.inputMode = 'decimal'; field.id = 'amount';
    if (base) {
      const cur = opts.servings || base * (opts.scale || 1);
      field.min = '1'; field.max = '999'; field.step = '1'; field.value = String(+cur.toFixed(2));
      field.setAttribute('aria-label', `Number of ${label}`);
      const set = n => n > 0 && n <= 999 && again({servings: Math.abs(n - base) < 1e-6 ? null : n, scale: null}, 'amount');
      field.addEventListener('change', () => set(parseFloat(field.value)));
      const minus = button('−', () => set(Math.max(1, Math.round(cur) - 1)), 'quiet step-btn');
      const plus = button('+', () => set(Math.round(cur) + 1), 'quiet step-btn');
      minus.setAttribute('aria-label', `Fewer ${label}`); plus.setAttribute('aria-label', `More ${label}`);
      stepper.append(minus, field, plus);
      row.append(element('span','Makes','amount-label'), stepper, element('span', label, 'amount-unit'));
      const chips = element('div',undefined,'chips');
      for (const m of [0.5, 1, 1.5, 2, 3]) {
        const chip = button(m === 1 ? 'As written' : `${fmt(m)}×`, () => set(base * m), 'chip');
        chip.setAttribute('aria-pressed', String(Math.abs(cur - base * m) < 1e-6));
        chips.append(chip);
      }
      row.append(chips);
      panel.append(row, element('p', v.factor !== 1
        ? `Scaled from ${fmt(base)} to ${fmt(cur)} ${label}. Changed amounts are highlighted and use real measuring cups and spoons; cooking times may need adjusting.`
        : `As written, this makes ${fmt(base)} ${label}.`, 'amount-note'));
    } else {
      const x = opts.scale || 1;
      field.min = '0.25'; field.max = '20'; field.step = '0.5'; field.value = String(x);
      field.setAttribute('aria-label', 'Batch multiplier');
      const set = n => n > 0 && n <= 20 && again({scale: n === 1 ? null : n, servings: null}, 'amount');
      field.addEventListener('change', () => set(parseFloat(field.value)));
      const minus = button('−', () => set(Math.max(0.25, x - 0.5)), 'quiet step-btn');
      const plus = button('+', () => set(Math.min(20, x + 0.5)), 'quiet step-btn');
      minus.setAttribute('aria-label','Smaller batch'); plus.setAttribute('aria-label','Bigger batch');
      stepper.append(minus, field, plus);
      row.append(element('span','Batch','amount-label'), stepper, element('span','× recipe','amount-unit'));
      const chips = element('div',undefined,'chips');
      for (const m of [0.5, 1, 1.5, 2, 3]) {
        const chip = button(m === 1 ? 'As written' : `${fmt(m)}×`, () => set(m), 'chip');
        chip.setAttribute('aria-pressed', String(Math.abs(x - m) < 1e-6));
        chips.append(chip);
      }
      row.append(chips);
      const ask = element('form',undefined,'makes');
      ask.autocomplete = 'off';
      const askLabel = element('label','This recipe doesn’t say how many it makes. Know? Enter it to pick servings instead.');
      askLabel.htmlFor = 'makes-n';
      const n = element('input'); n.type = 'number'; n.id = 'makes-n'; n.min = '0.5'; n.max = '999'; n.step = '0.5'; n.required = true; n.placeholder = 'e.g. 6';
      const go = element('button','Use servings','primary'); go.type = 'submit';
      const line = element('div',undefined,'makes-row'); line.append(n, element('span','servings'), go);
      ask.append(askLabel, line);
      ask.addEventListener('submit', event => {
        event.preventDefault();
        const made = parseFloat(n.value);
        if (!(made > 0 && made <= 999)) return;
        makesMemory.set(`${recipe.title}#${vi}`, made);
        again({servings: x === 1 ? null : made * x, scale: null}, 'amount');
      });
      panel.append(row, element('p', x !== 1
        ? `Every amount is multiplied by ${fmt(x)} and uses real measuring cups and spoons; changed amounts are highlighted.`
        : 'Scale the whole batch, or tell it how many it makes.', 'amount-note'), ask);
    }
    page.append(panel);
  }

  const body = element('div',undefined,'recipe-main');
  const ingredients = element('section'), method = element('section',undefined,'method');
  ingredients.append(element('h2','Ingredients'));
  const list = element('ul',undefined,'ingredients');
  v.lines.forEach((line, i) => {
    if (line.k !== 'ingredient' || !line.t.trim()) return;
    const li = element('li'), label = element('label'), box = element('input'), text = element('span');
    box.type = 'checkbox';
    box.checked = ticks.has(i);
    box.addEventListener('change', () => { if (box.checked) ticks.add(i); else ticks.delete(i); });
    text.append(scaledText(line, v.factor));
    label.append(box,text);
    li.append(label);
    list.append(li);
  });
  ingredients.append(list.children.length ? list : element('p','No separate ingredient list.'));
  body.append(ingredients,method);
  const steps = v.lines.filter(l => l.k === 'step' && l.t.trim());
  const methodTitle = element('h2','Method');
  const allSteps = element('ol');
  allSteps.append(...steps.map(s => { const li = element('li'); li.append(scaledText(s, v.factor)); return li; }));
  method.append(methodTitle,allSteps.children.length ? allSteps : element('p','No numbered method in this recipe.'));
  const notes = v.lines.filter(l => (l.k === 'note' || l.k === 'meta') && l.t.trim());
  if (notes.length) {
    const extra = element('div',undefined,'extra');
    extra.append(element('h3','Recipe notes'),...notes.map(n => { const p = element('p'); p.append(scaledText(n, v.factor)); return p; }));
    method.append(extra);
  }
  const cook = element('div');
  cook.hidden = true;
  let active = 0;
  if (steps.length) {
    const label = element('h2'), copy = element('p',undefined,'step-copy');
    const nav = element('div',undefined,'step-controls');
    label.tabIndex = -1;
    const previous = button('← Previous',() => step(active-1));
    const next = button('Next →',() => step(active+1),'primary');
    const toggle = button('Cook step by step',() => {
      cook.hidden = !cook.hidden;
      method.hidden = !cook.hidden;
      toggle.textContent = cook.hidden ? 'Cook step by step' : 'Show full method';
      (cook.hidden ? toggle : label).focus();
    },'primary');
    function step(index) {
      active = Math.max(0,Math.min(index,steps.length-1));
      label.textContent = `Step ${active+1} of ${steps.length}`;
      copy.replaceChildren(scaledText(steps[active], v.factor));
      previous.disabled = active === 0;
      next.disabled = active === steps.length-1;
      if (!cook.hidden) label.focus();
    }
    nav.append(previous,next);
    cook.append(label,copy,nav);
    if (opts.cooking) {
      cook.hidden = false; method.hidden = true; toggle.textContent = 'Show full method';
    }
    step(opts.step || 0);
    controls.append(toggle);
    body.append(cook);
  }
  page.append(body);
  if (v.lines.some(l => l.k === 'section' && l.t.trim())) {
    const original = element('details',undefined,'extra');
    original.append(element('summary','View original recipe text'));
    for (const {k,t} of v.lines) original.append(element(k === 'section' ? 'h3' : 'p',t));
    page.append(original);
  }
  if (opts.keepScroll) return;
  show('reading');
  focusTop(title);
}
// Keep the unlock key in the address bar, so saving the page as a favourite opens it directly.
function showKeyInAddress(key) {
  if (location.hash !== `#key=${key}`) history.replaceState(null,'',`${location.pathname}#key=${key}`);
}
function lockBook() {
  lockRevision++;
  if (location.hash) history.replaceState(null,'',location.pathname);
  currentKey = '';
  makesMemory = new Map();
  entries = []; matches = []; selected = ''; recipeButton = null;
  $('reading').replaceChildren();
  $('results').replaceChildren();
  $('tabs').replaceChildren();
  $('chapter').replaceChildren();
  $('search').value = '';
  $('phrase').value = '';
  $('bookmark-link').value = '';
  $('paste-bookmark').open = false;
  $('status').textContent = '';
  $('matches').textContent = '';
  $('bookmark-status').textContent = '';
  $('bookmark').hidden = true;
  $('lock').hidden = true;
  show('cover');
}
async function unlock(access) {
  if (unlocking) return;
  if (!globalThis.crypto?.subtle) {
    $('status').textContent = 'Open this cookbook over HTTPS in a current browser.';
    return;
  }
  const field = $('phrase'), submit = $('unlock').querySelector('button');
  const revision = lockRevision;
  field.value = '';
  submit.disabled = true;
  field.disabled = true;
  unlocking = true;
  $('status').textContent = 'Opening the cookbook…';
  try {
    let payload;
    try {
      const response = await fetch('./book.json',{cache:'no-store',credentials:'omit',redirect:'error'});
      if (!response.ok) throw new Error('No snapshot');
      payload = await response.json();
    } catch {
      if (revision === lockRevision) $('status').textContent = 'The encrypted cookbook could not be loaded. Check your connection and try again.';
      return;
    }
    const {book,key} = await openBook(payload,access);
    if (revision !== lockRevision) return;
    currentKey = key;
    remember(key);
    showKeyInAddress(key);
    $('status').textContent = '';
    loadIndex(book.recipes);
  } catch (error) {
    if (revision !== lockRevision) return;
    if (access.remembered) {
      forget();
      $('status').textContent = 'The cookbook was updated with a new key. Open it once more with your unlock link.';
      return;
    }
    $('status').textContent = access.key !== undefined
      ? 'This private bookmark could not unlock the book. Check that you copied the full private link.'
      : error.name === 'OperationError'
      ? 'Couldn’t open the cookbook. Check the passphrase and try again.'
      : 'This cookbook file could not be opened. Check for an updated link.';
  } finally {
    access.phrase = access.key = undefined;
    field.value = '';
    field.disabled = false;
    submit.disabled = false;
    unlocking = false;
    if (revision === lockRevision && !$('cover').hidden) field.focus();
  }
}
$('unlock').addEventListener('submit',event => {
  event.preventDefault();
  void unlock({phrase:foldPhrase($('phrase').value)});
});
const publicLink = new URL('./',location.href);
async function useBookmark(value) {
  let link;
  try { link = new URL(value.trim()); } catch {
    $('status').textContent = 'Paste the full private bookmark link.';
    return;
  }
  if (link.origin !== publicLink.origin || link.username || link.password ||
      ![publicLink.pathname,`${publicLink.pathname}index.html`].includes(link.pathname) ||
      !/^#key=[A-Za-z0-9_-]{43}$/.test(link.hash)) {
    $('status').textContent = 'This isn’t a private bookmark for this cookbook.';
    return;
  }
  await unlock({key:link.hash.slice(5)});
}
$('use-copied-bookmark').addEventListener('click',async () => {
  const revision = lockRevision;
  let value;
  try { value = await navigator.clipboard.readText(); } catch {
    if (revision !== lockRevision || $('cover').hidden) return;
    $('paste-bookmark').open = true;
    $('bookmark-link').focus();
    $('status').textContent = 'Clipboard access was blocked. Paste the private link in the box.';
    return;
  }
  if (revision === lockRevision && !$('cover').hidden) await useBookmark(value);
});
$('open-bookmark').addEventListener('submit',event => {
  event.preventDefault();
  const field = $('bookmark-link'), value = field.value;
  field.value = '';
  void useBookmark(value);
});
$('bookmark').addEventListener('click',async () => {
  if (!currentKey) return;
  const revision = lockRevision, url = new URL(publicLink);
  url.hash = `key=${currentKey}`;
  if (navigator.share) {
    try { await navigator.share({title:'Family Recipes', url:url.href}); return; }
    catch (error) { if (error?.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url.href);
    if (revision === lockRevision) $('bookmark-status').textContent = 'Link copied. It opens the cookbook straight away, so share it only with family.';
  } catch {
    if (revision === lockRevision) $('bookmark-status').textContent = 'Couldn’t copy. Copy the address from the address bar instead; it already includes the unlock key.';
  }
});
$('lock').addEventListener('click',() => {forget(); lockBook(); $('phrase').focus();});
$('search').addEventListener('input',renderIndex);
$('chapter').addEventListener('change',() => {selected = $('chapter').value; renderIndex();});
$('surprise').addEventListener('click',() => {
  if (matches.length) {
    recipeButton = $('surprise');
    openRecipe(matches[Math.floor(Math.random()*matches.length)]);
  }
});
function openBookmarkFragment() {
  if (!location.hash.startsWith('#key=')) return;
  const key = location.hash.slice(5);
  if (key === currentKey) return;
  void unlock({key});
}
window.addEventListener('hashchange',openBookmarkFragment);
if (location.hash.startsWith('#key=')) openBookmarkFragment();
else if (/^[A-Za-z0-9_-]{43}$/.test(remembered())) void unlock({key: remembered(), remembered: true});

import {openBook} from './seal.mjs';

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
const fold = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
const chapters = () => [...new Set(entries.map(r => r.category))].sort((a,b) => a.localeCompare(b));
let entries = [], matches = [], selected = '', recipeButton = null, unlocking = false, lockRevision = 0;
let currentKey = '';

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
    searchable: fold([r.title, r.category, r.mainIngredient, ...r.tags,
      ...r.lines.filter(l => l.k === 'ingredient').map(l => l.t)].join(' ')),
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
    copy.append(element('strong',r.title,'row-title'),element('small',[r.category,r.cookTime].filter(Boolean).join(' · ')));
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
function openRecipe(recipe) {
  const page = $('reading');
  const title = element('h1',recipe.title);
  const controls = element('div',undefined,'recipe-tools');
  controls.append(button('← Recipe index',closeRecipe));
  page.replaceChildren(controls,title);
  const metadata = [recipe.category,recipe.cookTime,recipe.servingsLabel].filter(Boolean);
  page.append(element('p',metadata.join(' · '),'metadata'));
  if (recipe.description) page.append(element('p',recipe.description,'summary'));
  const body = element('div',undefined,'recipe-main');
  const ingredients = element('section'), method = element('section',undefined,'method');
  ingredients.append(element('h2','Ingredients'));
  const list = element('ul',undefined,'ingredients');
  for (const {t} of recipe.lines.filter(l => l.k === 'ingredient' && l.t.trim())) {
    const li = element('li'), label = element('label'), box = element('input');
    box.type = 'checkbox';
    label.append(box,element('span',t));
    li.append(label);
    list.append(li);
  }
  ingredients.append(list.children.length ? list : element('p','No separate ingredient list.'));
  body.append(ingredients,method);
  const steps = recipe.lines.filter(l => l.k === 'step' && l.t.trim()).map(l => l.t);
  const methodTitle = element('h2','Method');
  const allSteps = element('ol');
  allSteps.append(...steps.map(s => element('li',s)));
  method.append(methodTitle,allSteps.children.length ? allSteps : element('p','No numbered method in this recipe.'));
  const notes = recipe.lines.filter(l => (l.k === 'note' || l.k === 'meta') && l.t.trim());
  if (notes.length) {
    const extra = element('div',undefined,'extra');
    extra.append(element('h3','Recipe notes'),...notes.map(n => element('p',n.t)));
    method.append(extra);
  }
  if (steps.length) {
    const cook = element('div'), label = element('h2'), copy = element('p',undefined,'step-copy');
    const nav = element('div',undefined,'step-controls');
    let active = 0;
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
      copy.textContent = steps[active];
      previous.disabled = active === 0;
      next.disabled = active === steps.length-1;
      if (!cook.hidden) label.focus();
    }
    nav.append(previous,next);
    cook.append(label,copy,nav);
    cook.hidden = true;
    step(0);
    controls.append(toggle);
    body.append(cook);
  }
  page.append(body);
  if (recipe.lines.some(l => l.k === 'section' && l.t.trim())) {
    const original = element('details',undefined,'extra');
    original.append(element('summary','View original recipe text'));
    for (const {k,t} of recipe.lines) original.append(element(k === 'section' ? 'h3' : 'p',t));
    page.append(original);
  }
  show('reading');
  focusTop(title);
}
function lockBook() {
  lockRevision++;
  currentKey = '';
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
    $('status').textContent = '';
    loadIndex(book.recipes);
  } catch (error) {
    if (revision !== lockRevision) return;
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
  void unlock({phrase:$('phrase').value});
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
$('share').addEventListener('click',async () => {
  const status = $('share-status');
  try {
    await navigator.clipboard.writeText(publicLink.href);
    status.textContent = 'Public link copied. It does not unlock the cookbook.';
  } catch {
    const link = element('a','Public cookbook link');
    link.href = publicLink.href;
    status.replaceChildren('Could not copy. Copy this link manually: ',link);
  }
});
$('bookmark').addEventListener('click',async () => {
  if (!currentKey) return;
  const revision = lockRevision, url = new URL(publicLink);
  url.hash = `key=${currentKey}`;
  try {
    await navigator.clipboard.writeText(url.href);
    if (revision === lockRevision) $('bookmark-status').textContent = 'Copied. Save it privately: anyone with this bookmark can unlock the cookbook.';
  } catch {
    if (revision === lockRevision) $('bookmark-status').textContent = 'Clipboard access was blocked. Allow it in your browser and try again.';
  }
});
$('lock').addEventListener('click',() => {lockBook(); $('phrase').focus();});
$('search').addEventListener('input',renderIndex);
$('chapter').addEventListener('change',() => {selected = $('chapter').value; renderIndex();});
$('surprise').addEventListener('click',() => {
  if (matches.length) {
    recipeButton = $('surprise');
    openRecipe(matches[Math.floor(Math.random()*matches.length)]);
  }
});
window.addEventListener('pagehide',lockBook);
function openBookmarkFragment() {
  if (!location.hash.startsWith('#key=')) return;
  const key = location.hash.slice(5);
  history.replaceState(null,'',location.pathname);
  void unlock({key});
}
window.addEventListener('hashchange',openBookmarkFragment);
openBookmarkFragment();

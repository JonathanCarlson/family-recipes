const text = new TextEncoder();
const b64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), x => String.fromCharCode(x)).join(''));
const unb64 = (value) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const iterations = 600000;
const context = text.encode('cookbook:1');
const acceptedKinds = new Set(['ingredient', 'step', 'section', 'meta', 'note']);

export function projectBook(source) {
  const recipes = source?.recipes;
  if (!Array.isArray(recipes) || !recipes.length || recipes.length > 10000) {
    throw new Error('Choose a cookbook JSON export with at least one recipe.');
  }
  const string = value => typeof value === 'string' ? value : '';
  const amount = value => typeof value === 'number' && value > 0 && value < 10000 ? value : null;
  const linesOf = lines => {
    if (!Array.isArray(lines) || lines.some(l => !l || !acceptedKinds.has(l.k) || typeof l.t !== 'string')) {
      throw new Error('This export has an unsupported recipe format.');
    }
    return lines.map(({k,t}) => ({k,t}));
  };
  return {recipes: recipes.filter(r => !r?.deleted).map(r => {
    if (!r || !string(r.title).trim()) throw new Error('This export has an unsupported recipe format.');
    const variants = Array.isArray(r.variants) && r.variants.length > 1 ? r.variants.slice(0, 6).map(v => ({
      name: string(v?.name).slice(0, 40) || 'Version', note: string(v?.note).slice(0, 200),
      servings: amount(v?.servings), servingsLabel: string(v?.servingsLabel), lines: linesOf(v?.lines),
    })) : null;
    const book = {
      title: r.title, category: string(r.category).trim() || 'Unsorted',
      description: string(r.description), cookTime: string(r.cookTime),
      servings: amount(r.servings), servingsLabel: string(r.servingsLabel), mainIngredient: string(r.mainIngredient),
      favorite: r.favorite === true, tags: Array.isArray(r.tags) ? r.tags.filter(t => typeof t === 'string') : [],
      lines: variants ? variants[0].lines : linesOf(r.lines),
    };
    if (variants) book.variants = variants;
    return book;
  })};
}

async function derive(phrase, salt) {
  const material = await crypto.subtle.importKey('raw', text.encode(phrase), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', iterations, salt},material,256));
}

const importAES = (bytes,usage) => crypto.subtle.importKey('raw',bytes,'AES-GCM',false,[usage]);
const bookmarkKey = bytes => b64(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');

export async function seal(source, phrase, salt = crypto.getRandomValues(new Uint8Array(16))) {
  if (salt.length !== 16) throw new Error('Invalid cookbook salt.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await derive(phrase,salt);
  let key;
  try { key = await importAES(bytes,'encrypt'); }
  finally { bytes.fill(0); }
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:context}, key,
    text.encode(JSON.stringify(projectBook(source), (_key,value) => typeof value === 'string'
      ? value.replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/gi,'[link omitted]')
             .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[email omitted]')
             .replace(/(?<!\d)(?:\+1[. -]?)?(?:\(\d{3}\)[ ]*|\d{3}[ .-])\d{3}[ .-]\d{4}(?!\d)/g,'[phone omitted]')
      : value)));
  return {v:1, salt:b64(salt), iv:b64(iv), ciphertext:b64(ciphertext)};
}

export async function openBook(payload, {phrase, key:token}) {
  if (payload?.v !== 1 || typeof payload.ciphertext !== 'string' ||
      typeof payload.salt !== 'string' || typeof payload.iv !== 'string' ||
      payload.salt.length !== 24 || payload.iv.length !== 16 || payload.ciphertext.length > 14000000) {
    throw new Error('Unsupported encrypted cookbook.');
  }
  const salt = unb64(payload.salt), iv = unb64(payload.iv), ciphertext = unb64(payload.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length <= 16) throw new Error('Invalid encrypted cookbook.');
  if (token !== undefined && !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token)) throw new Error('Invalid cookbook bookmark.');
  const bytes = token === undefined ? await derive(phrase,salt) : unb64(token.replaceAll('-','+').replaceAll('_','/')+'=');
  try {
    const key = await importAES(bytes,'decrypt');
    const plaintext = await crypto.subtle.decrypt({name:'AES-GCM', iv, additionalData:context}, key, ciphertext);
    return {book:projectBook(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(plaintext))), key:bookmarkKey(bytes)};
  } finally { bytes.fill(0); }
}

export async function unseal(payload,phrase) {
  return (await openBook(payload,{phrase})).book;
}

/* Recipe parsing, scaling and import — a faithful port of lib/recipes_core.py.
 * Keep the two in step: tools/check_parity.mjs compares their output on every seed line. */
(function (root) {
  "use strict";

  // ------------------------------------------------------------ quantities
  const UNICODE_FRAC = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8, "⅕": 1 / 5, "⅙": 1 / 6, "⅚": 5 / 6 };
  const UF = Object.keys(UNICODE_FRAC).join("");
  const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const NUM = "(?:\\d+\\s*[-\\u2010]\\s*\\d+/\\d+|\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d*\\s?[" + UF + "]|\\d+(?:\\.\\d+)?)";
  const RANGE_SEP = "\\s*(?:-|–|—|to|or)\\s*";
  const QTY_SRC = "(?<![\\w/.])(" + NUM + ")(?:(" + RANGE_SEP + ")(" + NUM + "))?(\\+)?(?:(?![\\w/])|(?=(?:g|kg|mg|ml|l|oz|lbs?)\\b))";
  const UNIT_ALIASES = { tsp: "tsp", tsps: "tsp", teaspoon: "tsp", teaspoons: "tsp", t: "tsp", tbsp: "Tbsp", tbsps: "Tbsp", tbs: "Tbsp", tablespoon: "Tbsp", tablespoons: "Tbsp", T: "Tbsp", c: "c", cup: "c", cups: "c",
    qt: "qt", qts: "qt", quart: "qt", quarts: "qt", pt: "pt", pts: "pt", pint: "pt", pints: "pt",
    oz: "oz", ounce: "oz", ounces: "oz", lb: "lb", lbs: "lb", pound: "lb", pounds: "lb" };
  const VOLUME_TSP = { tsp: 1, Tbsp: 3, c: 48, pt: 96, qt: 192 };
  const WEIGHT_OZ = { oz: 1, lb: 16 };
  const UNIT_WORDS = "c|cups?|tbsps?|tbs|tablespoons?|tsps?|teaspoons?|t|lbs?|pounds?|oz|ounces?|cans?|pkgs?|packages?" +
    "|envelopes?|cloves?|cubes?|sticks?|qts?|quarts?|pts?|pints?|gal|gallons?|g|grams?|kg|ml|l|liters?" +
    "|litres?|dozen|slices?|eggs?|dash(?:es)?|pinch(?:es)?|bags?|box(?:es)?|jars?|bunch(?:es)?|heads?" +
    "|large|medium|small|squares?|sq|bottles?|containers?|cartons?|pieces?|scoops?|handfuls?|sprigs?" +
    "|stalks?|ribs?|whole|apples?|potatoes|onions?|bananas?|carrots?|tomatoes|lemons?|limes?";
  const UNIT_AFTER_RE = new RegExp("^\\s*(" + UNIT_WORDS + ")\\b\\.?", "i");
  const WORD_QTY_SRC = "\\b(" + Object.keys(WORD_NUM).join("|") + ")(?=\\s+(?:" + UNIT_WORDS + ")\\b)";
  const PAREN_GAP_RE = new RegExp("^\\s*(?:(?:" + UNIT_WORDS + ")\\b\\.?)?\\s*\\(\\s*(?:about\\s+|approx\\.?\\s+)?$", "i");

  function parseNumber(s) {
    if (s == null) return null;
    s = s.trim();
    let m = s.match(/^(\d+)\s*[-\u2010]\s*(\d+)\/(\d+)$/) || s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return +m[3] ? +m[1] + +m[2] / +m[3] : null;
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return +m[2] ? +m[1] / +m[2] : null;
    m = s.match(new RegExp("^(\\d*)\\s?([" + UF + "])$"));
    if (m) return (m[1] ? +m[1] : 0) + UNICODE_FRAC[m[2]];
    if (/^\d+(?:\.\d+)?$/.test(s)) return parseFloat(s);
    return WORD_NUM[s.toLowerCase()] ?? null;
  }
  function parenDepthAt(text, pos) {
    let d = 0;
    for (const ch of text.slice(0, pos)) { if (ch === "(") d++; else if (ch === ")" && d) d--; }
    return d;
  }
  function unitOf(word) {
    if (word === "T") return "Tbsp";
    if (word === "t") return "tsp";
    return UNIT_ALIASES[word.toLowerCase()] || null;
  }

  function ingredientSegments(text, requireUnit = false) {
    const cands = [];
    for (const m of text.matchAll(new RegExp(QTY_SRC, "gi"))) cands.push([m.index, m.index + m[0].length, m[1], m[3], !!m[4]]);
    for (const m of text.matchAll(new RegExp(WORD_QTY_SRC, "gi"))) cands.push([m.index, m.index + m[1].length, m[1], undefined, false]);
    cands.sort((a, b) => a[0] - b[0]);
    const segs = [];
    let last = 0, firstQtyEnd = null, prevHadUnit = false;
    for (const [start, end, loS, hiS, plus] of cands) {
      if (start < last) continue;
      const lo = parseNumber(loS);
      const hi = hiS ? parseNumber(hiS) : null;
      if (lo == null) continue;
      const after = text.slice(end), before = text.slice(0, start);
      if (/^\s*x\s*\d/i.test(after) || /\d\s*x\s*$/i.test(before)) continue;
      if (/^\s*(?:deg|degrees|°|inch|in\b|"|min\b|mins|minutes|hrs?\b|hours?|seconds|%|\)|th\b|st\b)/i.test(after)) continue;
      const unitM = after.match(UNIT_AFTER_RE);
      if (/#\s*$/.test(before)) continue;
      if (parenDepthAt(text, start) > 0) {
        if (!(unitM && prevHadUnit && PAREN_GAP_RE.test(text.slice(last, start)))) continue;
      }
      const atStart = !before.replace(/[ \-•*\t]/g, "") && !requireUnit;
      if (requireUnit && (!unitM || /^\s*(?:min|minutes)\b/i.test(after))) continue;
      if (!(atStart || unitM)) continue;
      if (firstQtyEnd != null && !text.slice(firstQtyEnd, start).trim()) continue;
      const unit = unitM ? unitOf(unitM[1]) : null;
      const segEnd = unit ? end + unitM[0].length : end;
      if (start > last) segs.push({ t: text.slice(last, start) });
      const seg = { q: [lo, hi], u: unit, src: text.slice(start, segEnd), plus };
      if (unitM && !unit && /^eggs?$/i.test(unitM[1])) seg.egg = true;
      segs.push(seg);
      last = segEnd;
      prevHadUnit = !!unitM;
      if (firstQtyEnd == null) firstQtyEnd = segEnd;
    }
    if (last < text.length) segs.push({ t: text.slice(last) });
    return segs;
  }

  const NICE_FRACS = [[0, ""], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];
  const FRAC_SYM = [[1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"]];
  function fmtNum(x) {
    if (x == null) return "";
    if (x >= 10) {
      const r = Math.floor(x * 2 + 0.5) / 2;
      return r === Math.trunc(r) ? String(Math.trunc(r)) : `${Math.trunc(r)}½`;
    }
    let whole = Math.trunc(x);
    const frac = x - whole;
    let best = NICE_FRACS[0];
    for (const f of NICE_FRACS) if (Math.abs(f[0] - frac) < Math.abs(best[0] - frac)) best = f;
    let sym;
    if (best[0] === 1) { whole += 1; sym = ""; } else sym = best[1];
    if (whole === 0 && !sym) return x > 0 ? "¼" : "0";
    return (whole ? String(whole) : "") + sym;
  }
  function mixed(x) {
    const whole = Math.trunc(x + 1e-9), frac = x - whole;
    for (const [v, sym] of FRAC_SYM) if (Math.abs(frac - v) < 1e-6) return (whole ? String(whole) : "") + sym;
    return String(whole);
  }
  const CUP_FRACS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
  const TBSP_OPTS = [0, 1, 1.5, 2, 2.5, 3];
  const TSP_OPTS = [0, 1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75];
  const QT_FRACS = [0, 1 / 4, 1 / 2, 3 / 4];
  function keyLess(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  }
  function measureVolume(tspAmount, origUnit) {
    if (tspAmount < 0.09) return [[0, "pinch"]];
    const uniq = (arr) => [...new Set(arr)].sort((p, q) => p - q);
    const maxC = Math.trunc(tspAmount / 48) + 1;
    const cups = [];
    for (let w = 0; w <= maxC; w++) for (const f of CUP_FRACS) if ((w + f) * 48 <= tspAmount * 1.1) cups.push(w + f);
    let qts = [0];
    if ((origUnit === "qt" || origUnit === "pt") && tspAmount >= 192 * 0.97) {
      const q = [];
      for (let w = 1; w <= Math.trunc(tspAmount / 192) + 1; w++) for (const f of QT_FRACS) if ((w + f) * 192 <= tspAmount * 1.1) q.push(w + f);
      qts = [...uniq(q), 0];
    }
    let best = null;
    for (const q of qts) for (const c of uniq(cups)) {
      if (q && c >= 4) continue;
      for (const t of TBSP_OPTS) for (const sp of TSP_OPTS) {
        const total = q * 192 + c * 48 + t * 3 + sp;
        if (total <= 0) continue;
        const err = Math.abs(total - tspAmount) / tspAmount;
        const terms = [[q, "qt"], [c, "c"], [t, "Tbsp"], [sp, "tsp"]].filter(([x]) => x);
        const tier = err <= 0.03 ? 0 : err <= 0.07 ? 1 : err <= 0.15 ? 2 : 3;
        const off = terms.filter(([, u]) => u !== origUnit).length;
        const key = tier < 3 ? [tier, terms.length, off, err] : [tier, err, terms.length, off];
        if (!best || keyLess(key, best[0])) best = [key, terms];
      }
    }
    return best[1];
  }
  function fmtTerms(terms) {
    if (terms[0][1] === "pinch") return "a pinch";
    return terms.map(([x, u]) => `${mixed(x)} ${u}`).join(" + ");
  }
  function fmtWeight(oz, origUnit) {
    if (origUnit === "lb" && oz >= 3.9) {
      const lb = oz / 16, q = Math.floor(lb * 4 + 0.5) / 4;
      if (lb >= 1 || Math.abs(q - lb) <= 0.04 * lb) return [q < 10 ? fmtNum(q) : fmtNum(lb), "lb"];
    }
    const v = oz < 4 ? Math.floor(oz * 2 + 0.5) / 2 : Math.floor(oz + 0.5);
    return [fmtNum(Math.max(v, 0.5)), "oz"];
  }
  function formatQuantity(seg, factor) {
    if (Math.abs(factor - 1) < 1e-9) return seg.src;
    const [lo, hi] = seg.q;
    const unit = seg.u;
    let lo2 = lo * factor, hi2 = hi != null ? hi * factor : null;
    const plus = seg.plus;
    if (VOLUME_TSP[unit]) {
      const a = measureVolume(lo2 * VOLUME_TSP[unit], unit);
      if (hi2 == null) {
        if (a.length > 1 || a[0][1] === "pinch") return fmtTerms(a) + (plus ? " (or more)" : "");
        return `${mixed(a[0][0])}${plus ? "+" : ""} ${a[0][1]}`;
      }
      const b = measureVolume(hi2 * VOLUME_TSP[unit], unit);
      if (a.length === 1 && b.length === 1 && a[0][1] === b[0][1] && a[0][1] !== "pinch") return `${mixed(a[0][0])}–${mixed(b[0][0])}${plus ? "+" : ""} ${a[0][1]}`;
      return `${fmtTerms(a)} to ${fmtTerms(b)}`;
    }
    if (WEIGHT_OZ[unit]) {
      const [n1, u1] = fmtWeight(lo2 * WEIGHT_OZ[unit], unit);
      if (hi2 == null) return `${n1}${plus ? "+" : ""} ${u1}`;
      const [n2, u2] = fmtWeight(hi2 * WEIGHT_OZ[unit], unit);
      return u1 === u2 ? `${n1}–${n2}${plus ? "+" : ""} ${u2}` : `${n1} ${u1} to ${n2} ${u2}`;
    }
    if (seg.egg) {
      lo2 = Math.max(1, Math.floor(lo2 + 0.5));
      hi2 = hi2 != null ? Math.max(lo2, Math.floor(hi2 + 0.5)) : null;
      return String(lo2) + (hi2 != null && hi2 !== lo2 ? `–${hi2}` : "") + (plus ? "+" : "");
    }
    return fmtNum(lo2) + (hi2 != null ? `–${fmtNum(hi2)}` : "") + (plus ? "+" : "");
  }
  const COUNT_WORDS = { egg: "eggs", can: "cans", clove: "cloves", package: "packages", slice: "slices", cube: "cubes", stick: "sticks",
    jar: "jars", box: "boxes", bag: "bags", envelope: "envelopes", onion: "onions", potato: "potatoes", tomato: "tomatoes",
    banana: "bananas", apple: "apples", carrot: "carrots", lemon: "lemons", lime: "limes", carton: "cartons", bottle: "bottles",
    container: "containers", head: "heads", stalk: "stalks", square: "squares", piece: "pieces" };
  const SINGULAR = Object.fromEntries(Object.entries(COUNT_WORDS).map(([k, v]) => [v, k]));
  function applyScale(segs, factor) {
    segs.forEach((sg, i) => {
      if (!("q" in sg)) return;
      sg.out = formatQuantity(sg, factor);
      const nxt = i + 1 < segs.length && "t" in segs[i + 1] ? segs[i + 1] : null;
      if (Math.abs(factor - 1) < 1e-9 || !nxt) return;
      if (sg.out === "a pinch" && !/^\s*of\b/i.test(nxt.t)) {
        if (/^\s+[A-Za-z]/.test(nxt.t)) nxt.t = nxt.t.replace(/^(\s*)/, "$1of ");
        return;
      }
      if (sg.u) return;
      const m = nxt.t.match(/^(\s+)([A-Za-z]+)\b/);
      if (!m) return;
      const [lo, hi] = sg.q;
      let n = (hi != null ? hi : lo) * factor;
      if (sg.egg) n = Math.max(1, Math.floor(n + 0.5));
      const many = hi != null || n > 1.001;
      const lw = m[2].toLowerCase();
      let nw = many ? COUNT_WORDS[lw] : SINGULAR[lw];
      if (nw) {
        if (m[2][0] !== m[2][0].toLowerCase()) nw = nw[0].toUpperCase() + nw.slice(1);
        nxt.t = m[1] + nw + nxt.t.slice(m[0].length);
      }
    });
    return segs;
  }
  function scaleLine(text, factor, requireUnit = false) {
    return applyScale(ingredientSegments(text, requireUnit), factor).map((s) => ("t" in s ? s.t : s.out)).join("");
  }

  // ------------------------------------------------------------ classification
  const VERBS = new Set(`add allow arrange assemble bake baste beat blend boil break bring broil brown brush buy chill chop coat
combine cook cool core cover cream crumble crush cube cut dab defrost dice dip dissolve divide do don't dot
drain dredge drizzle drop dust fill flip fluff fold form freeze fry garnish grate grease grill heat hold
insert keep knead layer leave let line marinate mash measure melt microwave mince mix mush open peel place
plop pop pour preheat prepare press put reduce refrigerate reheat remove repeat return rinse roll rub
saute sauté scoop score scrape sear season serve set shake shape shred sift simmer skim slice soak
spoon spray spread sprinkle squeeze start steam stir store strain stuff substitute take taste thaw thin
toast top toss transfer try turn use wait warm wash whip whisk wrap you if when while once after before
then meanwhile until make check watch it this these that`.split(/\s+/));
  const NOTE_RE = /^\s*(?:\(|notes?\b|hints?\b|tips?\b|variations?\b|[\w']+ variations?\b|optional\b|or\b|serving suggestion|keeps\b|holds\b|for (?:a |best|speed|chocolate|\d)|this (?:may|is|can)|(?:the )?original\b|good (?:with|on)|really good|always yummy)/i;
  const META_RE = /(\b\d{3}\s*(?:deg|degrees|°|f\b)|\boven\b|\bbake\s*@|\bserves\b|\bservings?\b|\byi?e?i?lds?\b|\byileds\b|\bmakes\b|\b\d+\s*x\s*\d+\b|\bcrock ?pot\b|\bslow cooker\b|^\s*\d+\s*(?:-\s*\d+\s*)?(?:min|minutes|hrs?|hours)\b|\bcooks? (?:down|about)\b|\bon stovetop\b|\btime:)/i;
  const SERVES_RE = new RegExp("\\b(?:serves|servings?|feeds)\\s*:?\\s*(?:about\\s+|approx\\.?\\s+)?(" + NUM + ")", "i");
  const YIELD_RE = new RegExp("\\b(?:yi?e?i?lds?|yileds|makes)\\s*:?\\s*(?:about\\s+|approx\\.?\\s+)?(" + NUM + ")\\s*(dozen)?\\s*([a-z]+)?", "i");
  const HEADING_WORD_RE = /^(?:the |for (?:the )?)?(?:topping|filling|sauce|crust|dressing|glaze|frosting|icing|batter|marinade|streusel|garnish|dough|gravy|base|syrup)s?$/i;
  const QTY_ANY = () => new RegExp(QTY_SRC, "i");
  const WORD_QTY_ANY = () => new RegExp(WORD_QTY_SRC, "i");

  function startsWithQty(s) {
    const s2 = s.replace(/^[ \-•*\t]+/, "");
    if (/^\d+\s*\)/.test(s2) || /^\d+\s*x\s*\d/i.test(s2)) return false;
    if (/^\d{3}\s*(?:deg|degrees|°)/i.test(s2)) return false;
    if (new RegExp("^" + NUM).test(s2)) return true;
    return /^(?:a|an|one|two|three|four|half|dash|pinch|couple)\b/i.test(s2) && s2.length < 70 && !s2.trimEnd().endsWith(":");
  }
  function firstWord(s) {
    const m = s.match(/^[\s\-•*]*([A-Za-z']+)/);
    return m ? m[1].toLowerCase() : "";
  }
  function isMeta(t, index) {
    const hasSize = SERVES_RE.test(t) || YIELD_RE.test(t);
    if (t.length >= 90 || !META_RE.test(t)) return false;
    if (!(index < 4 || hasSize)) return false;
    if (startsWithQty(t) && !hasSize) return false;
    if (["mix", "add", "stir", "combine", "pour", "put", "cook", "fry", "brown", "melt"].includes(firstWord(t)) && !hasSize) return false;
    return true;
  }
  function classifyLine(s, index = 0, state = {}) {
    const t = s.trim(), low = t.toLowerCase();
    if (!t) return null;
    if (/^(?:ingredients?|you(?:'ll)? need|what you need)\s*:?$/.test(low)) { state.mode = "ingredients"; return "section"; }
    if (/^(?:directions?|instructions?|method|preparation|steps?|to make)\s*:?$/.test(low)) { state.mode = "steps"; return "section"; }
    if (/^notes?\s*:?$/.test(low)) { state.mode = "notes"; return "section"; }
    if (state.mode === "notes") return "note";
    if (isMeta(t, index)) return "meta";
    if (NOTE_RE.test(t)) return "note";
    if (state.mode === "ingredients" && t.length < 120 && !t.endsWith(":")) return "ingredient";
    if (t.endsWith(":") && t.length <= 90) return "section";
    if (HEADING_WORD_RE.test(t)) return "section";
    if (state.mode === "steps") return "step";
    const fw = firstWord(t);
    if (t.includes(" -- ") && t.length < 160 && !/\b(?:min|minutes|hours?)\b/i.test(t)) {
      const after = t.split(" -- ").slice(1).join(" -- ");
      if (QTY_ANY().test(after) || WORD_QTY_ANY().test(after) || /^\s*(?:about|approx|a little|some|just enough)\b/i.test(after)) return "ingredient";
    }
    if (startsWithQty(t)) {
      if (t.length > 110 && /\b(?:until|then|minutes|stir|mix)\b/.test(low)) return "step";
      return "ingredient";
    }
    if (t.includes(" -- ") && !VERBS.has(fw)) {
      const parts = t.split(" -- ");
      if (QTY_ANY().test(parts.slice(1).join(" -- ")) || parts[0].length < 30) return "ingredient";
    }
    if (t.length <= 45 && !/[.!?]$/.test(t) && !VERBS.has(fw)) return "ingredient";
    return "step";
  }
  function cleanText(s) {
    if (s == null) return "";
    return String(s).replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  }
  function classifyLines(rawLines) {
    const state = {}, out = [];
    for (let line of rawLines) {
      line = cleanText(line);
      if (!line) continue;
      const k = classifyLine(line, out.length, state);
      if (k) out.push({ k, t: line });
    }
    return out;
  }

  // ------------------------------------------------------------ derived views
  const YIELD_NOUNS = "cookies|muffins|rolls|biscuits|bars|brownies|squares|pancakes|waffles|loaves|loaf|cupcakes|cakes|pies|servings|people|portions|pieces|slices|cups|quarts|pints|balls|tortillas|crepes|scones|donuts|treats";
  const HEADER_ONLY_RE = /^(?:ingredients?|you(?:'ll)? need|what you need|directions?|instructions?|method|preparation|notes?|steps?|to make)\s*:?$/i;

  function detectServings(lines) {
    for (const ln of lines) {
      if (ln.k === "ingredient") continue;
      const m = ln.t.match(SERVES_RE);
      if (m) { const v = parseNumber(m[1]); if (v) return [v, "servings"]; }
    }
    for (const ln of lines) {
      if (ln.k === "ingredient") continue;
      const m = ln.t.match(YIELD_RE);
      if (m) {
        let v = parseNumber(m[1]);
        if (v) {
          if (m[2]) v *= 12;
          const tail = ln.t.slice(m.index + m[0].indexOf(m[1]) + m[1].length).toLowerCase();
          const noun = tail.match(new RegExp("^\\s*(?:dozen\\s*)?(?:[a-z-]+\\s+){0,2}?(" + YIELD_NOUNS + ")\\b"));
          return [v, noun ? noun[1] : "items"];
        }
      }
    }
    return [null, null];
  }

  const INGREDIENT_FILLER = new Set(`cup cups c tbsp tsp lb lbs pound pounds oz ounce ounces can cans package packages pkg large medium small fresh
chopped diced minced sliced grated shredded melted softened divided optional finely roughly cut into pieces
about plus more taste to for of and or the a an whole cold warm room temperature packed firmly lightly beaten
peeled seeded halved quartered cubed drained rinsed thinly thick inch inches clove cloves stick sticks quart
pint dash pinch teaspoon teaspoons tablespoon tablespoons gram grams ml kg serving needed if as such each`.split(/\s+/));
  const singular = (w) => (w.endsWith("s") && w.length > 3 ? w.slice(0, -1) : w);
  function ingredientKeywords(text) {
    let t = text.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/,.*$/, "");
    return new Set((t.match(/[a-z]+/g) || []).filter((w) => w.length >= 3 && !INGREDIENT_FILLER.has(w)).map(singular));
  }
  function headNoun(text) {
    let t = text.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[,;*].*$/, "");
    const toks = (t.match(/[a-z]+/g) || []).filter((w) => w.length >= 3 && !INGREDIENT_FILLER.has(w));
    return toks.length ? singular(toks[toks.length - 1]) : null;
  }
  function attachByMention(steps, lines) {
    steps.forEach((s) => (s.ingredients = []));
    const stepToks = steps.map((s) => new Set((s.text.toLowerCase().match(/[a-z]+/g) || []).map(singular)));
    lines.forEach((ln, idx) => {
      if (ln.k !== "ingredient") return;
      const kws = ingredientKeywords(ln.t), head = headNoun(ln.t);
      let target = head ? steps.find((s, i) => stepToks[i].has(head)) : undefined;
      if (!target) target = steps.find((s, i) => [...kws].some((k) => stepToks[i].has(k)));
      if (target) target.ingredients.push(idx);
    });
    return steps;
  }
  function buildSteps(lines) {
    const kinds = lines.map((l) => l.k);
    const firstInstr = kinds.indexOf("step");
    const ingredientsFirst = firstInstr >= 0 && kinds.includes("ingredient") &&
      kinds.slice(firstInstr).every((k) => k !== "ingredient") && kinds.filter((k) => k === "step").length >= 3;
    if (ingredientsFirst) {
      const steps = [];
      let head = null;
      lines.forEach((ln, i) => {
        if (ln.k === "step") { steps.push({ text: (head ? head + " " : "") + ln.t, ingredients: [], notes: [] }); head = null; }
        else if (ln.k === "section" && i > firstInstr && !HEADER_ONLY_RE.test(ln.t)) head = ln.t;
        else if (ln.k === "note" && steps.length) steps[steps.length - 1].notes.push(ln.t);
      });
      return attachByMention(steps, lines);
    }
    const steps = [];
    let pending = [], current = null;
    const flush = () => { if (current) { steps.push(current); current = null; } };
    lines.forEach((ln, idx) => {
      const k = ln.k;
      if (k === "meta") return;
      if (k === "section") {
        flush();
        if (HEADER_ONLY_RE.test(ln.t)) return;
        current = { text: ln.t, ingredients: pending.slice(), notes: [] };
        pending = [];
      } else if (k === "ingredient") {
        if (current) current.ingredients.push(idx); else pending.push(idx);
      } else if (k === "step") {
        if (current && !current.ingredients.length) { current.text += " " + ln.t; flush(); return; }
        flush();
        steps.push({ text: ln.t, ingredients: pending, notes: [] });
        pending = [];
      } else if (k === "note") {
        const target = current || steps[steps.length - 1];
        if (target) target.notes.push(ln.t);
        else steps.push({ text: "", ingredients: [], notes: [ln.t] });
      }
    });
    flush();
    if (pending.length) steps.push({ text: steps.length ? "Combine:" : "Gather and combine:", ingredients: pending, notes: [] });
    return steps.filter((s) => s.text || s.ingredients.length || s.notes.length);
  }

  function slugify(title) {
    const s = title.normalize("NFKD").replace(/[^\x00-\x7f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
    return s.slice(0, 60) || "recipe";
  }
  function baseServings(r) {
    if (r.servings) return [+r.servings, r.servingsLabel || "servings"];
    return detectServings(r.lines || []);
  }
  function withOut(segs, factor) { return applyScale(segs, factor); }
  function variantIndex(recipe, variant) {
    const vs = recipe.variants || [];
    if (!vs.length || variant == null || variant === "") return 0;
    if (typeof variant === "number" || /^\d+$/.test(String(variant))) {
      const i = +variant;
      if (i >= 0 && i < vs.length) return i;
      throw new Error(`There are only ${vs.length} variants`);
    }
    const key = String(variant).trim().toLowerCase();
    let i = vs.findIndex((v) => (v.name || "").toLowerCase() === key);
    if (i < 0) i = vs.findIndex((v) => (v.name || "").toLowerCase().includes(key));
    if (i < 0) throw new Error(`No variant called ${variant}`);
    return i;
  }
  function withVariant(recipe, variant) {
    const vs = recipe.variants || [];
    if (!vs.length) return recipe;
    const i = variantIndex(recipe, variant), v = vs[i];
    const r = { ...recipe, lines: v.lines || [], variant: i };
    delete r.servings; delete r.servingsLabel;
    if (v.servings) { r.servings = v.servings; r.servingsLabel = v.servingsLabel || "servings"; }
    return r;
  }
  function allLines(recipe) {
    const vs = recipe.variants || [];
    return vs.length ? vs.flatMap((v) => v.lines || []) : recipe.lines || [];
  }
  function view(recipe, servings, scale, variant, makes) {
    recipe = withVariant(recipe, variant);
    const lines = recipe.lines || [];
    let [base, label] = baseServings(recipe);
    if (makes && +makes > 0) { base = +makes; label = label || "servings"; }
    let factor = 1;
    if (scale) factor = +scale; else if (servings && base) factor = servings / base;
    if (!(factor > 0 && factor <= 100)) throw new Error("Scale must be between 0 and 100");
    const outLines = lines.map((ln) => {
      const item = { k: ln.k, t: ln.t };
      if (["ingredient", "step", "section", "note"].includes(ln.k)) {
        const unitOnly = ln.k !== "ingredient";
        const segs = ingredientSegments(ln.t, unitOnly);
        if (segs.some((s) => "q" in s)) {
          item.segs = withOut(segs, factor);
          if (factor !== 1) item.scaled = segs.map((s) => ("t" in s ? s.t : s.out)).join("");
        }
      }
      return item;
    });
    const steps = buildSteps(lines);
    steps.forEach((st) => {
      const segs = ingredientSegments(st.text, true);
      if (segs.some((s) => "q" in s)) {
        st.segs = withOut(segs, factor);
        if (factor !== 1) st.scaledText = segs.map((s) => ("t" in s ? s.t : s.out)).join("");
      }
    });
    return { ...recipe, lines: outLines, steps, baseServings: base, servingsLabel: label || "servings", factor };
  }
  function toText(recipe, servings, scale, variant, makes) {
    const v = view(recipe, servings, scale, variant, makes);
    const out = [v.title];
    const vs = recipe.variants || [];
    if (vs.length) {
      const cur = vs[v.variant];
      out.push(`Variant: ${cur.name}` + (cur.note ? ` — ${cur.note}` : ""));
      out.push("Other variant(s): " + vs.filter((_, i) => i !== v.variant).map((x) => x.name + (x.note ? ` (${x.note})` : "")).join("; "));
    }
    if (v.factor !== 1) out.push(v.baseServings ? `Scaled to ${fmtNum(v.baseServings * v.factor)} ${v.servingsLabel} (original makes ${fmtNum(v.baseServings)})` : `Scaled ×${fmtNum(v.factor)}`);
    else if (v.baseServings) out.push(`Makes ${fmtNum(v.baseServings)} ${v.servingsLabel}`);
    v.lines.filter((l) => l.k === "meta").forEach((l) => out.push(l.t));
    out.push("", "Ingredients:");
    v.lines.forEach((ln) => {
      if (ln.k === "ingredient") out.push("- " + (ln.scaled || ln.t));
      else if (ln.k === "section" && !HEADER_ONLY_RE.test(ln.t)) out.push(ln.t);
    });
    out.push("", "Steps:");
    let n = 0;
    v.steps.forEach((s) => {
      if (s.text) out.push(`${++n}. ${s.scaledText || s.text}`);
      s.notes.forEach((x) => out.push(`   Note: ${x}`));
    });
    if (v.source && v.source.url) out.push("", "Source: " + v.source.url);
    return out.join("\n");
  }

  // ------------------------------------------------------------ search
  function normTokens(s) {
    const t = (s || "").toLowerCase().normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
    return (t.match(/[a-z0-9]+/g) || []).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  }
  const STOP = new Set("a an the and or of with for to in recipe recipes me my our some how do i make what can we".split(" "));
  function search(recipes, q = "", { category, favorite, cookTime, tag } = {}) {
    const qt = normTokens(q).filter((t) => !STOP.has(t));
    const results = [];
    for (const r of recipes) {
      if (r.deleted) continue;
      if (category && (r.category || "").toLowerCase() !== category.toLowerCase()) continue;
      if (favorite && !r.favorite) continue;
      if (cookTime && (r.cookTime || "") !== cookTime) continue;
      if (tag && !(r.tags || []).map((x) => x.toLowerCase()).includes(tag.toLowerCase())) continue;
      if (!qt.length) { results.push([0, r]); continue; }
      const fields = [
        [10, normTokens(r.title)],
        [4, normTokens([r.category || "", r.mainIngredient || "", ...(r.tags || [])].join(" "))],
        [3, normTokens(allLines(r).filter((l) => l.k === "ingredient").map((l) => l.t).join(" "))],
        [1, normTokens(allLines(r).filter((l) => l.k !== "ingredient").map((l) => l.t).join(" ") + " " +
          (r.variants || []).map((v) => `${v.name || ""} ${v.note || ""}`).join(" ") + " " + (r.description || ""))],
      ];
      let score = 0, ok = true;
      for (const t of qt) {
        let best = 0;
        for (const [w, toks] of fields) {
          if (toks.includes(t)) best = Math.max(best, w * 2);
          else if (t.length >= 3 && toks.some((x) => x.startsWith(t))) best = Math.max(best, w);
        }
        if (!best) { ok = false; break; }
        score += best;
      }
      if (ok) results.push([score + (r.favorite ? 1 : 0), r]);
    }
    results.sort((a, b) => b[0] - a[0] || a[1].title.toLowerCase().localeCompare(b[1].title.toLowerCase()));
    return results.map((x) => x[1]);
  }
  function summary(r) {
    const ings = (r.lines || []).filter((l) => l.k === "ingredient").map((l) => l.t);
    const [base, label] = baseServings(r);
    const out = {
      id: r.id, title: r.title, category: r.category, tags: r.tags || [], favorite: !!r.favorite, cookTime: r.cookTime,
      mainIngredient: r.mainIngredient, servings: base, servingsLabel: label, ingredientCount: ings.length,
      preview: ings.slice(0, 6).map((i) => i.replace(/\s*--.*$/, "")).join(", ").slice(0, 180),
    };
    if (r.variants && r.variants.length) out.variants = r.variants.map((v) => v.name);
    return out;
  }

  // ------------------------------------------------------------ records
  const KINDS = ["meta", "ingredient", "section", "step", "note"];
  function newRecipe(title, lines, kw = {}) {
    title = cleanText(title) || "Untitled recipe";
    const r = {
      title: title[0].toUpperCase() + title.slice(1), category: kw.category || "Uncategorized", tags: kw.tags || [],
      favorite: !!kw.favorite, cookTime: kw.cookTime || null, mainIngredient: kw.mainIngredient || null, lines,
      source: kw.source || { type: "manual" }, description: kw.description || "", image: kw.image || null,
    };
    const [base, label] = detectServings(lines);
    if (base) { r.servings = base; r.servingsLabel = label; }
    return r;
  }
  function sanitize(r) {
    if (!r || typeof r !== "object") throw new Error("Recipe must be an object");
    const title = cleanText(r.title).slice(0, 200);
    if (!title) throw new Error("A recipe needs a title");
    const cleanLines = (src) => {
      const ls = (src || []).filter((l) => l && KINDS.includes(l.k) && cleanText(l.t)).map((l) => ({ k: l.k, t: cleanText(l.t).slice(0, 2000) }));
      if (ls.length > 400) throw new Error("That recipe is too long (over 400 lines)");
      return ls;
    };
    let variants = [];
    for (const v of (r.variants || []).slice(0, 6)) {
      if (!v || typeof v !== "object") continue;
      const cv = { name: cleanText(v.name).slice(0, 40) || `Version ${variants.length + 1}`, note: cleanText(v.note).slice(0, 200), lines: cleanLines(v.lines) };
      const vsv = parseFloat(v.servings);
      if (vsv > 0 && vsv <= 1000) { cv.servings = vsv; cv.servingsLabel = cleanText(v.servingsLabel).slice(0, 30) || "servings"; }
      variants.push(cv);
    }
    if (variants.length < 2) variants = [];
    const lines = variants.length ? variants[0].lines : cleanLines(r.lines);
    const out = {
      title, category: cleanText(r.category).slice(0, 60) || "Uncategorized",
      tags: [...new Set((r.tags || []).map((t) => cleanText(t).toLowerCase().slice(0, 40)).filter(Boolean))].sort().slice(0, 20),
      favorite: !!r.favorite, cookTime: ["Q", "M", "L"].includes(r.cookTime) ? r.cookTime : null,
      mainIngredient: cleanText(r.mainIngredient).slice(0, 40) || null, description: cleanText(r.description).slice(0, 1000),
      image: typeof r.image === "string" && /^https:\/\//.test(r.image) ? r.image : null, lines,
    };
    const sv = parseFloat(r.servings);
    if (sv > 0 && sv <= 1000) { out.servings = sv; out.servingsLabel = cleanText(r.servingsLabel).slice(0, 30) || "servings"; }
    if (variants.length) {
      out.variants = variants;
      delete out.servings; delete out.servingsLabel;
      if (variants[0].servings) { out.servings = variants[0].servings; out.servingsLabel = variants[0].servingsLabel; }
    }
    const src = r.source && typeof r.source === "object" ? r.source : {};
    out.source = {};
    for (const k of ["type", "url", "file", "sheet", "row", "alsoOn", "note"]) if (k in src) out.source[k] = src[k];
    out.source.type = out.source.type || "manual";
    for (const k of ["id", "createdBy", "createdAt", "updatedAt", "updatedBy"]) if (typeof r[k] === "string") out[k] = r[k];
    return out;
  }

  // ------------------------------------------------------------ importers
  const BULLET_RE = /^\s*(?:[-•*▢☐◦▪●]|step\s*\d+[.:)]?|\d+[.)])\s+/i;
  function importText(text, category, title) {
    let raw = (text || "").split("\n").map((l) => cleanText(l.replace(BULLET_RE, ""))).filter(Boolean);
    if (!raw.length) throw new Error("No text to import");
    if (!title) { title = raw[0].replace(/:$/, ""); raw = raw.slice(1); }
    return newRecipe(title, classifyLines(raw), { category, source: { type: "paste" } });
  }
  function isoDuration(s) {
    if (!s || typeof s !== "string") return null;
    const m = s.trim().match(/^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:[\d.]+S)?$/);
    if (!m || !(m[1] || m[2])) return null;
    return ((m[1] ? `${+m[1]} hr ` : "") + (m[2] ? `${+m[2]} min` : "")).trim();
  }
  function decodeEntities(s) {
    const map = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…" };
    return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return map[e.toLowerCase()] ?? m;
    });
  }
  function stripHtml(s) { return cleanText(decodeEntities(String(s ?? "").replace(/<[^>]+>/g, " "))); }
  function findRecipeObj(node) {
    if (Array.isArray(node)) { for (const n of node) { const r = findRecipeObj(n); if (r) return r; } }
    else if (node && typeof node === "object") {
      const t = node["@type"];
      if ((Array.isArray(t) ? t : [t]).includes("Recipe")) return node;
      for (const k of ["@graph", "mainEntity", "itemListElement"]) if (k in node) { const r = findRecipeObj(node[k]); if (r) return r; }
    }
    return null;
  }
  function recipeFromJsonld(obj, url) {
    const lines = [];
    for (const [label, key] of [["Prep", "prepTime"], ["Cook", "cookTime"], ["Total", "totalTime"]]) {
      const d = isoDuration(obj[key]);
      if (d) lines.push({ k: "meta", t: `${label} time: ${d}` });
    }
    let y = obj.recipeYield;
    if (Array.isArray(y)) y = y.find((v) => typeof v === "string" && !/^\d+$/.test(v.trim())) ?? y[0];
    if (y) {
      y = String(y).trim();
      lines.push({ k: "meta", t: /^\d+$/.test(y) ? "Serves " + y : /^(?:serves|makes|yields?)\b/i.test(y) ? y : "Makes " + y });
    }
    for (const ing of obj.recipeIngredient || obj.ingredients || []) { const t = stripHtml(ing); if (t) lines.push({ k: "ingredient", t }); }
    const addInstr = (node) => {
      if (typeof node === "string") {
        for (const part of (node.includes("<") ? stripHtml(node) : node).split(/\n+/)) if (part.trim()) lines.push({ k: "step", t: cleanText(part) });
      } else if (Array.isArray(node)) node.forEach(addInstr);
      else if (node && typeof node === "object") {
        if (node["@type"] === "HowToSection") {
          if (node.name) lines.push({ k: "section", t: stripHtml(node.name).replace(/:$/, "") + ":" });
          addInstr(node.itemListElement || []);
        } else {
          const txt = stripHtml(node.text || node.name || "");
          if (txt) lines.push({ k: "step", t: txt });
        }
      }
    };
    addInstr(obj.recipeInstructions || []);
    let img = obj.image;
    if (Array.isArray(img)) img = img[0];
    if (img && typeof img === "object") img = img.url;
    let cat = obj.recipeCategory;
    if (Array.isArray(cat)) cat = cat[0];
    const kw = obj.keywords;
    const tags = (typeof kw === "string" ? kw.split(",") : kw || []).filter((k) => typeof k === "string" && k.trim()).map((k) => k.trim().toLowerCase()).slice(0, 8);
    return newRecipe(stripHtml(obj.name), lines, {
      category: cat ? stripHtml(cat) : null, tags, source: { type: "url", url }, description: stripHtml(obj.description).slice(0, 600),
      image: typeof img === "string" && img.startsWith("http") ? img : null,
    });
  }
  function recipeFromHtml(page, url) {
    for (const m of page.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      const raw = m[1].trim();
      for (const cand of [raw, raw.replace(/[\x00-\x1f]/g, " ")]) {
        let data;
        try { data = JSON.parse(cand); } catch { continue; }
        const obj = findRecipeObj(data);
        if (obj) return recipeFromJsonld(obj, url);
        break;
      }
    }
    throw new Error("Couldn't find a recipe on that page. Copy the recipe text from the page and use Paste text instead.");
  }

  // ------------------------------------------------------------ xlsx (family layout)
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("That file isn't an .xlsx spreadsheet.");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {}, dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      const lp = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      files[name] = { method, data: u8.subarray(lp, lp + csize) };
    }
    return async (name) => {
      const f = files[name];
      if (!f) return null;
      if (f.method === 0) return dec.decode(f.data);
      const stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(stream).text();
    };
  }
  async function readXlsx(buf) {
    const get = await unzip(buf);
    const parse = (s) => new DOMParser().parseFromString(s, "application/xml");
    const ss = [];
    const sst = await get("xl/sharedStrings.xml");
    if (sst) for (const si of parse(sst).getElementsByTagName("si")) ss.push([...si.getElementsByTagName("t")].map((t) => t.textContent).join(""));
    const xfs = [];
    const styles = await get("xl/styles.xml");
    if (styles) {
      const st = parse(styles);
      const fontsEl = st.getElementsByTagName("fonts")[0];
      const fonts = fontsEl ? [...fontsEl.children].map((f) => { const b = f.getElementsByTagName("b")[0]; return !!b && !["0", "false"].includes(b.getAttribute("val") || "1"); }) : [];
      const cx = st.getElementsByTagName("cellXfs")[0];
      if (cx) for (const x of cx.children) xfs.push(fonts[+(x.getAttribute("fontId") || 0)] || false);
    }
    const wb = parse(await get("xl/workbook.xml"));
    const rels = {};
    for (const r of parse(await get("xl/_rels/workbook.xml.rels")).getElementsByTagName("Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
    const out = {};
    for (const s of wb.getElementsByTagName("sheet")) {
      const rid = s.getAttribute("r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      let t = rels[rid].replace(/^\//, "");
      if (!t.startsWith("xl/")) t = "xl/" + t;
      const rows = [];
      const doc = parse(await get(t));
      for (const row of doc.getElementsByTagName("row")) {
        const cells = {};
        for (const c of row.getElementsByTagName("c")) {
          const v = c.getElementsByTagName("v")[0], ty = c.getAttribute("t");
          let val;
          if (ty === "s" && v) val = ss[+v.textContent];
          else if (ty === "inlineStr") val = [...c.getElementsByTagName("t")].map((x) => x.textContent).join("");
          else val = v ? v.textContent : null;
          if (val == null || !String(val).trim()) continue;
          const ref = c.getAttribute("r").match(/[A-Z]+/)[0];
          let n = 0;
          for (const ch of ref) n = n * 26 + ch.charCodeAt(0) - 64;
          const si = +(c.getAttribute("s") || 0);
          cells[n - 1] = { v: String(val), b: xfs[si] || false };
        }
        if (Object.keys(cells).length) rows.push({ r: +row.getAttribute("r"), cells });
      }
      out[s.getAttribute("name")] = rows;
    }
    return out;
  }

  const SHEET_CATEGORY = { Dinner: "Dinner", BarBQ: "Grilling", Stovetop: "Dinner", Oven: "Dinner", "Long Cooks": "Dinner", Breads: "Breads", Breakfast: "Breakfast", Company: "Dinner", Desserts: "Desserts", Party: "Party & Snacks", Salads: "Salads", Sauces: "Sauces", Soups: "Soups", "Veg&Spuds": "Vegetables & Potatoes" };
  const SHEET_TAG = { Stovetop: "stovetop", Oven: "casserole", "Long Cooks": "long cook", BarBQ: "grill", Company: "company" };
  const MEAT = { B: "Beef", C: "Chicken", F: "Fish", H: "Hamburger", L: "Lobster", P: "Pork", T: "Tuna", V: "Various" };
  const DESSERT = { C: "cookies", B: "bars & brownies", D: "dessert" };
  const LEGEND_RE = /^(?:key to|total cooking time|[QML] = |F in column|favorite of carlson|quick \(|medium \(|long \(|(?:beef|hamburger|chicken|pork|fish|tuna|various|lobster)$|standard cookies|bar cookies|other kind of dessert|dinner recipes$|desserts$|ingredients and instructions$)/i;
  const CODE_RE = /^(?:[A-Z](?:\s*[,/]\s*[A-Z])*|\d{1,2})$/;
  const cookCode = (codes) => { for (const v of Object.values(codes)) for (const p of v.split(/[,/\s]+/)) if (["Q", "M", "L"].includes(p)) return p; return null; };
  const titleLike = (t) => t.length < 45 && !/[.!?:]/.test(t) && !VERBS.has(firstWord(t)) && !["for", "make", "or", "and", "note", "double", "greased"].includes(firstWord(t));

  async function parseFamilyWorkbook(buf, sourceName) {
    const book = await readXlsx(buf);
    const parsed = [];
    for (const [sheet, rows] of Object.entries(book)) {
      if (sheet === "Dinner Index" || !rows.length) continue;
      const counts = {};
      for (const row of rows) { const col = Math.max(...Object.keys(row.cells).map(Number)); counts[col] = (counts[col] || 0) + 1; }
      const bodyCol = +Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a));
      let current = null, subcat = null, altHeaders = [];
      for (const row of rows) {
        let cells = row.cells;
        let textCols = Object.keys(cells).map(Number).filter((c) => !CODE_RE.test(cells[c].v.trim())).sort((a, b) => a - b);
        if (!textCols.length) continue;
        let tcol = textCols[0];
        if (bodyCol > 0 && tcol < bodyCol && ["or", "and", "also"].includes(cells[tcol].v.trim().toLowerCase()) && textCols.length > 1) {
          const rest = textCols.filter((c) => c !== tcol);
          cells = { ...cells, [rest[0]]: { v: cells[tcol].v.trim() + " " + cells[rest[0]].v, b: false } };
          textCols = rest; tcol = rest[0];
        }
        const extraCols = textCols.filter((c) => c > tcol);
        let text = cleanText(cells[tcol].v);
        let extra = extraCols.map((c) => cleanText(cells[c].v));
        const codes = {};
        for (const c of Object.keys(cells).map(Number)) if (!textCols.includes(c)) codes[c] = cells[c].v.trim();
        const bold = cells[tcol].b;
        if (Object.values(cells).some((c) => ["name", "type", "favorite", "cook time", "meat type"].includes(c.v.trim().toLowerCase()))) continue;
        if (LEGEND_RE.test(text) && (!current || (text.length < 40 && !bold))) continue;
        if (!current && row === rows[0] && bold && bodyCol === 0) continue;
        const qtyLike = extra.length && extra.every((e) => new RegExp("^(?:" + NUM + ")\\s*[A-Za-z]*\\.?$|^\\d+\\s*x\\s*\\d+$").test(e));
        if (qtyLike && text.trimEnd().endsWith(":")) { altHeaders = extra; continue; }
        if (qtyLike) {
          let line = `${extra[0]} ${text}`;
          if (extra.length > 1) line += " (" + extra.slice(1).map((e, i) => `${altHeaders[i + 1] || "or"}: ${e}`).join("; ") + ")";
          text = line; extra = [];
        }
        let isTitle;
        if (bodyCol === 0) isTitle = bold;
        else if (tcol < bodyCol) isTitle = true;
        else if (cookCode(codes) && text.length < 70) isTitle = true;
        else {
          isTitle = bold && titleLike(text);
          if (bold && !isTitle && text.length < 45 && !/[.!?:]$/.test(text)) text += ":";
        }
        if (isTitle) {
          let title = text, firstLine = null;
          if (text.length > 50 && text.includes(":")) { const i = text.indexOf(":"); title = text.slice(0, i); firstLine = text.slice(i + 1); }
          title = title.trim().replace(/:$/, "").trim();
          if (current && !current.raw.length) subcat = current.title; else if (current) parsed.push(current);
          let fav = codes[0] === "F";
          const cook = cookCode(codes);
          const ms = title.match(/\s*\((serves [^)]*)\)\s*$/i);
          if (ms) { firstLine = ms[1]; title = title.slice(0, ms.index).trim(); }
          const tags = SHEET_TAG[sheet] ? [SHEET_TAG[sheet]] : [];
          if (sheet === "Desserts" && DESSERT[codes[0]]) { tags.push(DESSERT[codes[0]]); fav = false; }
          current = { title, sheet, row: row.r, favorite: fav, cookTime: cook, mainIngredient: sheet === "Dinner" ? MEAT[codes[2]] || null : null, tags, raw: [] };
          if (firstLine && firstLine.trim()) current.raw.push(firstLine.trim());
          current.raw.push(...extra);
          altHeaders = [];
        } else {
          if (!current) current = { title: `${sheet} basics`, sheet, row: row.r, favorite: false, cookTime: null, mainIngredient: null, tags: ["tips"], raw: [] };
          const num = Object.values(codes).find((v) => /^\d{1,2}$/.test(v));
          current.raw.push((num ? `${num}) ` : "") + text, ...extra);
        }
      }
      if (current && current.raw.length) parsed.push(current);
    }
    const out = [], byTitle = {};
    for (const p of parsed) {
      const lines = classifyLines(p.raw);
      if (!lines.length) continue;
      const key = p.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      const tags = p.tags.slice();
      if (/\b(?:basics?|rules|concepts|conversions|ideas|variations|alternatives|tips|things|meals)\b/i.test(p.title) || (p.sheet === "BarBQ" && !lines.some((l) => l.k === "ingredient"))) tags.push("tips");
      if (p.mainIngredient && p.mainIngredient !== "Various") tags.push(p.mainIngredient.toLowerCase());
      if (p.cookTime) tags.push({ Q: "quick", M: "under an hour", L: "long cook" }[p.cookTime]);
      if (byTitle[key]) {
        const ex = byTitle[key];
        ex.tags = [...new Set([...ex.tags, ...tags])].sort();
        ex.favorite = ex.favorite || p.favorite;
        ex.cookTime = ex.cookTime || p.cookTime;
        (ex.source.alsoOn = ex.source.alsoOn || []).push(p.sheet);
        if (lines.length > ex.lines.length + 2) ex.lines = lines;
        continue;
      }
      const r = newRecipe(p.title, lines, {
        category: SHEET_CATEGORY[p.sheet] || p.sheet, tags: [...new Set(tags)].sort(), favorite: p.favorite, cookTime: p.cookTime,
        mainIngredient: p.mainIngredient, source: { type: "family-spreadsheet", file: sourceName, sheet: p.sheet, row: p.row },
      });
      byTitle[key] = r;
      out.push(r);
    }
    return out;
  }

  root.RecipeCore = {
    KINDS, parseNumber, ingredientSegments, formatQuantity, scaleLine, fmtNum, measureVolume, applyScale, classifyLine, classifyLines, cleanText,
    detectServings, buildSteps, slugify, baseServings, view, toText, variantIndex, withVariant, allLines, search, summary, newRecipe, sanitize, importText,
    recipeFromJsonld, recipeFromHtml, readXlsx, parseFamilyWorkbook,
  };
})(typeof window !== "undefined" ? window : globalThis);

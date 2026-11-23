/**
 * Selector-list splitting and [a,b,c] specificity for the inspector's cascade bookkeeping.
 * Covers everyday selector syntax (ids, classes, attributes, pseudo-classes/elements,
 * combinators, and the common functional pseudo-classes). Exotic constructs fall back to
 * a best-effort count — the result is only used to order competing declarations of the
 * same property, never to decide whether a selector matches (the DOM does that).
 */
export type Specificity = readonly [number, number, number];

const NAME_START = /[a-zA-Z_-]/;
const NAME_CHAR = /[\w-]/;

/** Split a selector list on top-level commas (commas inside (), [] or "" stay together). */
export function splitSelectorList(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let quote = '';
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]!;
    if (quote) {
      if (ch === quote) quote = '';
      else if (ch === '\\') i++;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      out.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = selector.slice(start).trim();
  if (last) out.push(last);
  return out.filter(Boolean);
}

/** Matching-end index of the bracket/paren opened at `s[i]`, or s.length if unbalanced. */
function skipGroup(s: string, i: number): number {
  const open = s[i]!;
  const close = open === '(' ? ')' : ']';
  let depth = 0;
  let quote = '';
  for (; i < s.length; i++) {
    const ch = s[i]!;
    if (quote) {
      if (ch === quote) quote = '';
      else if (ch === '\\') i++;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return i;
}

/** The text inside the group opened at s[i]; also returns the index just past its close. */
function readGroup(s: string, i: number): [inner: string, next: number] {
  const end = skipGroup(s, i);
  return [s.slice(i + 1, end > i ? end - 1 : end), end];
}

function maxSpec(parts: string): Specificity {
  let best: Specificity = [0, 0, 0];
  for (const part of splitSelectorList(parts)) {
    const sp = specificityOf(part);
    if (compareSpecificity(sp, best) > 0) best = sp;
  }
  return best;
}

/**
 * [a,b,c] specificity of one complex selector (no top-level commas). `:is()`/`:has()`
 * contribute their most specific argument, `:where()` contributes nothing, `::element`
 * counts at element level, `&` counts as its parent context (zero on its own).
 */
export function specificityOf(selector: string): Specificity {
  let a = 0;
  let b = 0;
  let c = 0;
  const s = selector;
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '#') {
      a++;
      i++;
      while (i < s.length && NAME_CHAR.test(s[i]!)) i++;
    } else if (ch === '.') {
      b++;
      i++;
      while (i < s.length && NAME_CHAR.test(s[i]!)) i++;
    } else if (ch === '[') {
      b++;
      i = skipGroup(s, i);
    } else if (ch === ':') {
      if (s[i + 1] === ':') {
        c++;
        i += 2;
        while (i < s.length && NAME_CHAR.test(s[i]!)) i++;
        if (s[i] === '(') i = skipGroup(s, i);
      } else {
        i++;
        let name = '';
        while (i < s.length && NAME_CHAR.test(s[i]!)) name += s[i++]!;
        const fn = name.toLowerCase();
        if (s[i] === '(') {
          const [inner, next] = readGroup(s, i);
          i = next;
          if (fn === 'where') {
            /* zero specificity */
          } else if (fn === 'is' || fn === 'not' || fn === 'has' || fn === 'matches' || fn === 'any') {
            const sp = maxSpec(inner);
            a += sp[0];
            b += sp[1];
            c += sp[2];
          } else if (fn === 'nth-child' || fn === 'nth-last-child') {
            b++;
            const of = /\bof\b/i.exec(inner);
            if (of) {
              const sp = maxSpec(inner.slice(of.index + of[0].length));
              a += sp[0];
              b += sp[1];
              c += sp[2];
            }
          } else {
            b++;
          }
        } else {
          b++;
        }
      }
    } else if (ch === '&') {
      // Nesting selector: specificity comes from the parent context — nothing on its own.
      i++;
    } else if (ch === '*' || ch === '>' || ch === '+' || ch === '~' || ch === '|' || ch === ' ' || ch === ',' || ch === '/' || ch === '!') {
      i++;
      // Skip a trailing `!important` fragment so `!` doesn't reach the element branch.
      if (ch === '!') while (i < s.length && /[\w\s]/.test(s[i]!)) i++;
    } else if (NAME_START.test(ch)) {
      c++;
      while (i < s.length && NAME_CHAR.test(s[i]!)) i++;
    } else {
      i++;
    }
  }
  return [a, b, c];
}

/** Lexicographic compare: positive when x outranks y. */
export function compareSpecificity(x: Specificity, y: Specificity): number {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

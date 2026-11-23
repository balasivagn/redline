/**
 * Color parsing + HEX/RGB/HSL formatting for the inspector's format cycling.
 * Only computed-style spellings need to parse (rgb()/rgba(), hsl()/hsla() in both comma and
 * space-slash syntax, #hex, color(srgb …), 'transparent'). Anything else is returned raw —
 * the UI never invents a conversion it couldn't verify. Alpha is preserved in every format.
 */
export interface Rgba {
  /** 0–255 */
  r: number;
  g: number;
  b: number;
  /** 0–1 */
  a: number;
}

export const COLOR_FORMATS = ['rgb', 'hex', 'hsl'] as const;
export type ColorFormat = (typeof COLOR_FORMATS)[number];

const clamp255 = (n: number) => Math.min(255, Math.max(0, Math.round(n)));
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Trim an alpha for display: 0.5 stays '0.5', 1 stays '1', 0.333333 → '0.333'. */
const fmtAlpha = (a: number) => String(Math.round(a * 1000) / 1000);

/** One channel of rgb(): '42' or '42%'. */
function rgbChannel(tok: string): number | null {
  if (tok.endsWith('%')) {
    const n = parseFloat(tok);
    return Number.isFinite(n) ? clamp255((n / 100) * 255) : null;
  }
  const n = parseFloat(tok);
  return Number.isFinite(n) ? clamp255(n) : null;
}

function alphaChannel(tok: string): number | null {
  if (tok.endsWith('%')) {
    const n = parseFloat(tok);
    return Number.isFinite(n) ? clamp01(n / 100) : null;
  }
  const n = parseFloat(tok);
  return Number.isFinite(n) ? clamp01(n) : null;
}

/** Hue: '210', '210deg', '0.5turn', '3.14rad', '200grad'. */
function hueChannel(tok: string): number | null {
  const m = /^(-?\d+(?:\.\d+)?)(deg|turn|rad|grad)?$/i.exec(tok.trim());
  if (!m) return null;
  const n = parseFloat(m[1]!);
  const unit = (m[2] ?? 'deg').toLowerCase();
  const deg = unit === 'turn' ? n * 360 : unit === 'rad' ? (n * 180) / Math.PI : unit === 'grad' ? n * 0.9 : n;
  return ((deg % 360) + 360) % 360;
}

function percent(tok: string): number | null {
  const t = tok.trim();
  if (t.endsWith('%')) {
    const n = parseFloat(t);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
  }
  // Lenient: a bare number is treated as a percent (some serializers emit it).
  const n = parseFloat(t);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
}

/** Split a function body into channel tokens — comma lists or space lists with '/' alpha. */
function parseFnArgs(body: string): { channels: string[]; alpha: string | null } {
  const b = body.trim();
  if (b.includes(',')) {
    const parts = b.split(',').map((p) => p.trim());
    // rgba(…)/hsla(…) have 4 parts — the last is alpha; rgb()/hsl() have exactly 3.
    if (parts.length > 3) return { channels: parts.slice(0, -1), alpha: parts[parts.length - 1] ?? null };
    return { channels: parts, alpha: null };
  }
  const slash = b.split('/');
  const channels = slash[0]!.trim().split(/\s+/).filter(Boolean);
  const alpha = slash[1]?.trim() ?? null;
  return { channels, alpha };
}

/** rgb()/rgba() both syntaxes. */
function parseRgbArgs(args: { channels: string[]; alpha: string | null }): Rgba | null {
  const { channels, alpha } = args;
  if (channels.length !== 3) return null;
  const r = rgbChannel(channels[0]!);
  const g = rgbChannel(channels[1]!);
  const b = rgbChannel(channels[2]!);
  if (r === null || g === null || b === null) return null;
  const a = alpha === null || alpha === '' ? 1 : alphaChannel(alpha);
  if (a === null) return null;
  return { r, g, b, a };
}

function parseHslArgs(args: { channels: string[]; alpha: string | null }): Rgba | null {
  const { channels, alpha } = args;
  if (channels.length !== 3) return null;
  const h = hueChannel(channels[0]!);
  const s = percent(channels[1]!);
  const l = percent(channels[2]!);
  if (h === null || s === null || l === null) return null;
  const a = alpha === null || alpha === '' ? 1 : alphaChannel(alpha);
  if (a === null) return null;
  return hslToRgb(h, s, l, a);
}

export function hslToRgb(h: number, s: number, l: number, a: number): Rgba {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  const triple: [number, number, number] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const [r, g, b] = triple;
  return { r: clamp255((r + m) * 255), g: clamp255((g + m) * 255), b: clamp255((b + m) * 255), a };
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = 60 * (((gn - bn) / d) % 6);
  else if (max === gn) h = 60 * ((bn - rn) / d + 2);
  else h = 60 * ((rn - gn) / d + 4);
  return { h: ((h % 360) + 360) % 360, s: s * 100, l: l * 100 };
}

/** Parse a computed-style color. Returns null for anything we can't faithfully convert. */
export function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    const h = hex[1]!;
    const dig = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
    return {
      r: parseInt(dig.slice(0, 2), 16),
      g: parseInt(dig.slice(2, 4), 16),
      b: parseInt(dig.slice(4, 6), 16),
      a: dig.length === 8 ? Math.round((parseInt(dig.slice(6, 8), 16) / 255) * 1000) / 1000 : 1,
    };
  }
  const fn = /^([a-z][a-z0-9-]*)\((.*)\)$/.exec(s);
  if (!fn) return null;
  const name = fn[1]!;
  const args = parseFnArgs(fn[2]!);
  if (name === 'rgb' || name === 'rgba') return parseRgbArgs(args);
  if (name === 'hsl' || name === 'hsla') return parseHslArgs(args);
  if (name === 'color') {
    // color(srgb r g b / a) — channels are 0–1 floats
    const [space, ...channels] = args.channels;
    if (space === 'srgb' && channels.length === 3) {
      const ch = (t: string) => (Number.isFinite(parseFloat(t)) ? clamp255(parseFloat(t) * 255) : null);
      const r = ch(channels[0]!);
      const g = ch(channels[1]!);
      const b = ch(channels[2]!);
      if (r === null || g === null || b === null) return null;
      const a = args.alpha === null ? 1 : alphaChannel(args.alpha);
      if (a === null) return null;
      return { r, g, b, a };
    }
  }
  return null;
}

const hex2 = (n: number) => clamp255(n).toString(16).padStart(2, '0');

/** Format one channel count: hsl wants '50%' with at most one decimal. */
const pct = (n: number) => `${Math.round(n * 10) / 10}%`;
const deg = (n: number) => `${Math.round(n * 10) / 10}`;

/** `c` in the requested format. Alpha is carried in all three formats. */
export function formatColor(c: Rgba, format: ColorFormat): string {
  if (format === 'hex') {
    const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
    return c.a >= 1 ? base : `${base}${hex2(c.a * 255)}`;
  }
  if (format === 'rgb') {
    return c.a >= 1 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${fmtAlpha(c.a)})`;
  }
  const { h, s, l } = rgbToHsl(c.r, c.g, c.b);
  return c.a >= 1 ? `hsl(${deg(h)}, ${pct(s)}, ${pct(l)})` : `hsla(${deg(h)}, ${pct(s)}, ${pct(l)}, ${fmtAlpha(c.a)})`;
}

/**
 * `raw` rendered in `format`; the untouched raw string when it isn't a color we can
 * faithfully convert (unsupported function, malformed args). Never throws.
 */
export function colorIn(raw: string, format: ColorFormat): string {
  const parsed = parseColor(raw);
  return parsed ? formatColor(parsed, format) : raw;
}

/** Next format in the cycle rgb → hex → hsl → rgb. */
export function nextColorFormat(format: ColorFormat): ColorFormat {
  const i = COLOR_FORMATS.indexOf(format);
  return COLOR_FORMATS[(i + 1) % COLOR_FORMATS.length]!;
}

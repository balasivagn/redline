/** Color parsing + HEX/RGB/HSL cycling: alpha is retained; unknowns stay raw. */
import { describe, expect, it } from 'vitest';
import { colorIn, formatColor, nextColorFormat, parseColor } from './colors';

describe('parseColor', () => {
  it('parses every computed-style spelling', () => {
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('rgb(10 20 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('rgb(10 20 30 / 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('rgb(100% 0% 0% / 25%)')).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
    expect(parseColor('rgba(10,20,30,0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('#0a141e')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('#abc')).toEqual({ r: 170, g: 187, b: 204, a: 1 });
    expect(parseColor('#0a141e80')).toMatchObject({ r: 10, g: 20, b: 30, a: 0.502 });
    expect(parseColor('color(srgb 1 0 0 / 0.5)')).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('parses hsl in both syntaxes and converts to rgb', () => {
    expect(parseColor('hsl(0, 100%, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('hsla(120, 100%, 25%, 0.5)')).toEqual({ r: 0, g: 128, b: 0, a: 0.5 });
    expect(parseColor('hsl(240 100% 50% / 0.5)')).toEqual({ r: 0, g: 0, b: 255, a: 0.5 });
    expect(parseColor('hsl(0.5turn 100% 50%)')).toEqual({ r: 0, g: 255, b: 255, a: 1 });
  });

  it('returns null for unsupported spellings — callers keep the raw value', () => {
    for (const v of ['', 'rebeccapurple', 'color(display-p3 1 0 0)', 'oklch(0.7 0.1 250)', 'var(--c)', 'rgb(1, 2)']) {
      expect(parseColor(v)).toBeNull();
    }
  });
});

describe('formatColor — alpha is never dropped', () => {
  const c = { r: 10, g: 20, b: 30, a: 1 };
  const ca = { r: 10, g: 20, b: 30, a: 0.5 };

  it('hex keeps 8 digits when alpha < 1', () => {
    expect(formatColor(c, 'hex')).toBe('#0a141e');
    expect(formatColor(ca, 'hex')).toBe('#0a141e80');
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0 }, 'hex')).toBe('#00000000');
  });

  it('rgb uses rgba() when alpha < 1', () => {
    expect(formatColor(c, 'rgb')).toBe('rgb(10, 20, 30)');
    expect(formatColor(ca, 'rgb')).toBe('rgba(10, 20, 30, 0.5)');
  });

  it('hsl uses hsla() when alpha < 1 and converts the channels', () => {
    expect(formatColor({ r: 255, g: 0, b: 0, a: 1 }, 'hsl')).toBe('hsl(0, 100%, 50%)');
    expect(formatColor({ r: 0, g: 128, b: 0, a: 0.5 }, 'hsl')).toBe('hsla(120, 100%, 25.1%, 0.5)');
  });
});

describe('colorIn / nextColorFormat', () => {
  it('converts when parseable and returns the raw string when not', () => {
    expect(colorIn('rgb(10, 20, 30)', 'hex')).toBe('#0a141e');
    expect(colorIn('oklch(0.7 0.1 250)', 'hex')).toBe('oklch(0.7 0.1 250)');
    expect(colorIn('', 'rgb')).toBe('');
  });

  it('cycles rgb → hex → hsl → rgb', () => {
    expect(nextColorFormat('rgb')).toBe('hex');
    expect(nextColorFormat('hex')).toBe('hsl');
    expect(nextColorFormat('hsl')).toBe('rgb');
    // A full cycle over a computed rgb() value returns to an equivalent rgb() string.
    const v = 'rgb(10, 20, 30)';
    expect(colorIn(colorIn(colorIn(v, nextColorFormat('rgb')), nextColorFormat('hex')), nextColorFormat('hsl'))).toBe('rgb(10, 20, 30)');
  });

  it('alpha survives a full cycle', () => {
    const v = 'rgba(10, 20, 30, 0.5)';
    const hsl = colorIn(v, 'hsl');
    expect(hsl).toContain('0.5');
    expect(parseColor(hsl)).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    const hex = colorIn(v, 'hex');
    expect(parseColor(hex)).toEqual({ r: 10, g: 20, b: 30, a: 0.502 });
  });
});

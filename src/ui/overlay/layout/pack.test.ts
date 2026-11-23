/**
 * packPanels geometry: corner anchoring, gap separation, drawer reservation, stacking,
 * deterministic fallback order, height clamping on constrained viewports, anchor priority
 * and placement stability.
 */
import { describe, expect, it } from 'vitest';
import { cornerCandidates, packPanels, type PackPanel, type PanelPlacement } from './pack';

const VP = { width: 1280, height: 800 };
const INSET = 16;
const GAP = 12;

const panel = (id: string, corner: PackPanel['corner'], width: number, height: number, extra: Partial<PackPanel> = {}): PackPanel => ({
  id,
  corner,
  width,
  height,
  ...extra,
});

const box = (p: PanelPlacement) => ({ x: p.left, y: p.top, w: p.width, h: p.height });

const overlapArea = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Smallest edge-to-edge distance between two boxes (0 when they intersect). */
const separation = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
  return Math.hypot(dx, dy);
};

function expectInside(p: PanelPlacement, vp = VP, drawer = 0) {
  expect(p.left).toBeGreaterThanOrEqual(INSET - 0.5);
  expect(p.top).toBeGreaterThanOrEqual(INSET - 0.5);
  expect(p.left + p.width).toBeLessThanOrEqual(vp.width - INSET - drawer + 0.5);
  expect(p.top + p.height).toBeLessThanOrEqual(vp.height - INSET + 0.5);
}

describe('corner anchoring', () => {
  it.each([
    ['tl', INSET, INSET],
    ['tr', VP.width - INSET - 320, INSET],
    ['bl', INSET, VP.height - INSET - 200],
    ['br', VP.width - INSET - 320, VP.height - INSET - 200],
  ] as const)('places a lone panel at %s', (corner, left, top) => {
    const m = packPanels([panel('p', corner, 320, 200)], { viewport: VP });
    const p = m.get('p')!;
    expect(p.left).toBe(left);
    expect(p.top).toBe(top);
    expect(p.corner).toBe(corner);
    expect(p.maxHeight).toBe(VP.height - 2 * INSET);
  });

  it('fallback candidates visit same row, same column, then diagonal', () => {
    expect(cornerCandidates('br')).toEqual(['br', 'bl', 'tr', 'tl']);
    expect(cornerCandidates('tl')).toEqual(['tl', 'tr', 'bl', 'br']);
    expect(cornerCandidates('tr')).toEqual(['tr', 'tl', 'br', 'bl']);
    expect(cornerCandidates('bl')).toEqual(['bl', 'br', 'tl', 'tr']);
  });
});

describe('the anchor (main toolbar)', () => {
  it('packs first at its corner even when registered last', () => {
    const m = packPanels(
      [panel('palette', 'br', 300, 100), panel('toolbar', 'br', 340, 44, { anchor: true })],
      { viewport: VP },
    );
    const t = m.get('toolbar')!;
    expect(t.top).toBe(VP.height - INSET - 44);
    // the palette stacks above the anchor, separated by the contract gap
    const pal = m.get('palette')!;
    expect(pal.corner).toBe('br');
    expect(pal.top + pal.height).toBeLessThanOrEqual(t.top - GAP + 0.5);
    expect(separation(box(pal), box(t))).toBeGreaterThanOrEqual(GAP - 0.01);
  });

  it('keeps its corner when a same-corner panel arrived before it', () => {
    const m = packPanels(
      [panel('inspector', 'tr', 320, 300), panel('toolbar', 'tr', 340, 44, { anchor: true })],
      { viewport: VP },
    );
    expect(m.get('toolbar')!.top).toBe(INSET);
    const insp = m.get('inspector')!;
    expect(insp.corner).toBe('tr');
    expect(insp.top).toBe(INSET + 44 + GAP);
  });
});

describe('stacking and separation', () => {
  it('stacks same-corner panels inward with the minimum separation', () => {
    const m = packPanels(
      [
        panel('toolbar', 'br', 340, 44, { anchor: true }),
        panel('a', 'br', 300, 80),
        panel('b', 'br', 300, 80),
      ],
      { viewport: VP },
    );
    const a = m.get('a')!;
    const b = m.get('b')!;
    expect(a.top + a.height).toBe(VP.height - INSET - 44 - GAP);
    expect(b.top + b.height).toBe(a.top - GAP);
    for (const [x, y] of [
      ['a', 'toolbar'],
      ['b', 'toolbar'],
      ['a', 'b'],
    ] as const) {
      expect(separation(box(m.get(x)!), box(m.get(y)!)), `${x} vs ${y}`).toBeGreaterThanOrEqual(GAP - 0.01);
    }
  });

  it('relocates to the same-row mirror when the preferred corner cannot take it', () => {
    // 'br' leaves 180px after toolbar + a 520px stack — a 200px panel lands at 'bl'.
    const m = packPanels(
      [
        panel('toolbar', 'br', 340, 44, { anchor: true }),
        panel('stack-br', 'br', 300, 520),
        panel('late', 'br', 300, 200),
      ],
      { viewport: VP },
    );
    const late = m.get('late')!;
    expect(late.corner).toBe('bl');
    expect(late.left).toBe(INSET);
    expect(late.top + late.height).toBe(VP.height - INSET);
    for (const id of ['toolbar', 'stack-br']) {
      expect(overlapArea(box(m.get(id)!), box(late)), id).toBe(0);
    }
  });

  it('clamps to the best remaining room when no corner fits at natural height', () => {
    // Right column leaves 140px, left column leaves 186px — the panel clamps at 'bl',
    // the tallest grant, and still stays gap-separated and inside the viewport.
    const m = packPanels(
      [
        panel('toolbar', 'br', 340, 44, { anchor: true }),
        panel('stack-br', 'br', 300, 560),
        panel('stack-bl', 'bl', 300, 570),
        panel('late', 'br', 300, 200),
      ],
      { viewport: VP },
    );
    const late = m.get('late')!;
    expect(late.corner).toBe('bl');
    expect(late.height).toBe(186);
    expect(late.maxHeight).toBe(186);
    expectInside(late);
    for (const id of ['toolbar', 'stack-br', 'stack-bl']) {
      const other = box(m.get(id)!);
      expect(overlapArea(other, box(late)), id).toBe(0);
      expect(separation(other, box(late)), `gap vs ${id}`).toBeGreaterThanOrEqual(GAP - 0.01);
    }
  });
});

describe('drawer reservation', () => {
  it('moves right-anchored panels left of the drawer', () => {
    const m = packPanels([panel('toolbar', 'br', 340, 44, { anchor: true }), panel('g', 'tr', 200, 60)], {
      viewport: VP,
      drawerWidth: 380,
    });
    expect(m.get('toolbar')!.left + 340).toBe(VP.width - INSET - 380);
    expect(m.get('g')!.left + 200).toBe(VP.width - INSET - 380);
  });

  it('leaves left-anchored panels alone', () => {
    const m = packPanels([panel('g', 'tl', 200, 60)], { viewport: VP, drawerWidth: 380 });
    expect(m.get('g')!.left).toBe(INSET);
  });
});

describe('constrained viewports', () => {
  it('reduces panel height to the granted room instead of hiding it', () => {
    const m = packPanels(
      [panel('toolbar', 'br', 340, 44, { anchor: true }), panel('inspector', 'br', 320, 560)],
      { viewport: { width: 1280, height: 400 } },
    );
    const insp = m.get('inspector')!;
    expect(insp.height).toBeLessThan(560);
    expect(insp.maxHeight).toBe(insp.height);
    expectInside(insp, { width: 1280, height: 400 });
    expect(separation(box(insp), box(m.get('toolbar')!))).toBeGreaterThanOrEqual(GAP - 0.01);
  });

  it('clamps a panel taller than the whole viewport to the available area', () => {
    const m = packPanels([panel('huge', 'tl', 300, 2000)], { viewport: { width: 800, height: 500 } });
    const p = m.get('huge')!;
    expect(p.top).toBe(INSET);
    expect(p.height).toBe(500 - 2 * INSET);
    expectInside(p, { width: 800, height: 500 });
  });

  it('clamps width beyond the available area and keeps the panel on-screen', () => {
    const m = packPanels([panel('wide', 'br', 900, 100)], { viewport: { width: 640, height: 400 } });
    const p = m.get('wide')!;
    expect(p.width).toBe(640 - 2 * INSET);
    expectInside(p, { width: 640, height: 400 });
  });

  it('still packs on a degenerate viewport without dropping panels', () => {
    const m = packPanels(
      [panel('toolbar', 'br', 300, 40, { anchor: true }), panel('a', 'br', 200, 100), panel('b', 'tl', 200, 100)],
      { viewport: { width: 300, height: 120 } },
    );
    expect(m.size).toBe(3);
    expect(m.get('toolbar')!.corner).toBe('br');
  });
});

describe('priority and stability', () => {
  it('is deterministic: identical inputs give identical placements', () => {
    const panels = [
      panel('toolbar', 'br', 340, 44, { anchor: true }),
      panel('guides', 'br', 480, 84),
      panel('markup', 'bl', 520, 84),
      panel('inspector', 'tl', 320, 560),
    ];
    const a = packPanels(panels, { viewport: VP, drawerWidth: 380 });
    const b = packPanels(panels, { viewport: VP, drawerWidth: 380 });
    expect([...a.entries()]).toEqual([...b.entries()]);
  });

  it('earlier panels keep their slots when a later panel arrives', () => {
    const before = packPanels([panel('toolbar', 'br', 340, 44, { anchor: true }), panel('guides', 'br', 480, 84)], {
      viewport: VP,
    });
    const after = packPanels(
      [panel('toolbar', 'br', 340, 44, { anchor: true }), panel('guides', 'br', 480, 84), panel('inspector', 'br', 320, 400)],
      { viewport: VP },
    );
    expect(after.get('toolbar')).toEqual(before.get('toolbar'));
    expect(after.get('guides')).toEqual(before.get('guides'));
    expect(after.get('inspector')!.corner).toBe('br');
    expect(after.get('inspector')!.top + after.get('inspector')!.height).toBe(before.get('guides')!.top - GAP);
  });

  it('the workspace scenario never collides: toolbar + palettes + measure bar + inspector', () => {
    for (const corner of ['tl', 'tr', 'bl', 'br'] as const) {
      for (const drawerWidth of [0, 380]) {
        const m = packPanels(
          [
            panel('toolbar', corner, 340, 44, { anchor: true }),
            panel('guides-toggle', corner, 90, 28),
            panel('markup-toggle', corner, 90, 28),
            panel('measure-bar', corner.endsWith('r') ? 'tl' : 'tr', 460, 36),
            panel('inspector', 'br', 320, 500),
          ],
          { viewport: VP, drawerWidth },
        );
        const ids = [...m.keys()];
        for (let i = 0; i < ids.length; i++) {
          for (let j = i + 1; j < ids.length; j++) {
            const a = box(m.get(ids[i]!)!);
            const b = box(m.get(ids[j]!)!);
            expect(
              overlapArea(a, b),
              `${corner} drawer=${drawerWidth}: ${ids[i]} ∩ ${ids[j]}`,
            ).toBe(0);
          }
          expectInside(m.get(ids[i]!)!, VP, drawerWidth);
        }
      }
    }
  });
});

describe('granted room', () => {
  it('maxHeight is the room at the slot, capped by the declared cap', () => {
    const m = packPanels(
      [panel('toolbar', 'br', 340, 44, { anchor: true }), panel('inspector', 'br', 320, 400, { maxHeight: 560 })],
      { viewport: VP },
    );
    const insp = m.get('inspector')!;
    expect(insp.maxHeight).toBe(Math.min(560, VP.height - INSET - (INSET + 44 + GAP) - INSET));
  });

  it('a short slot grants less room but never overlaps the next panel', () => {
    const m = packPanels(
      [
        panel('toolbar', 'br', 340, 44, { anchor: true }),
        panel('a', 'br', 300, 500),
        panel('b', 'br', 300, 300, { maxHeight: 560 }),
      ],
      { viewport: VP },
    );
    // 'b' cannot fit at 'br' at natural height (toolbar+a take 44+500+2×12) → relocates.
    const b = m.get('b')!;
    expect(b.corner).not.toBe('br');
    const a = m.get('a')!;
    expect(overlapArea(box(a), box(b))).toBe(0);
  });
});

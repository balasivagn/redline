import { describe, expect, it } from 'vitest';
import { allGaps, gapAt, gapsAround, neighbors } from './gaps';
import type { AlignmentGuide } from './types';

const g = (id: string, axis: 'h' | 'v', position: number): AlignmentGuide => ({ id, axis, position });

const guides = [g('h1', 'h', 100), g('h2', 'h', 300), g('h3', 'h', 600), g('v1', 'v', 50), g('v2', 'v', 250)];

describe('neighbors', () => {
  it('finds the closest same-axis guides on each side', () => {
    const n = neighbors(guides, 'h', 200);
    expect(n.before?.id).toBe('h1');
    expect(n.after?.id).toBe('h2');
  });

  it('returns nulls at the edges', () => {
    expect(neighbors(guides, 'h', 50)).toEqual({ before: null, after: guides[0] });
    expect(neighbors(guides, 'h', 700).after).toBeNull();
  });

  it('skips a given id (the guide itself)', () => {
    const n = neighbors(guides, 'h', 300, 'h2');
    expect(n.before?.id).toBe('h1');
    expect(n.after?.id).toBe('h3');
  });
});

describe('gapAt', () => {
  it('returns the enclosing gap strictly between two guides', () => {
    expect(gapAt(guides, 'h', 200)).toEqual({ axis: 'h', from: 100, to: 300, distance: 200 });
    expect(gapAt(guides, 'v', 150)).toEqual({ axis: 'v', from: 50, to: 250, distance: 200 });
  });

  it('is null outside the outermost guides and exactly on a guide', () => {
    expect(gapAt(guides, 'h', 50)).toBeNull();
    expect(gapAt(guides, 'h', 700)).toBeNull();
    expect(gapAt(guides, 'h', 100)).toBeNull();
  });
});

describe('gapsAround', () => {
  it('reports distances to both neighbours', () => {
    const g2 = guides[1]!;
    expect(gapsAround(guides, g2).map((x) => x.distance)).toEqual([200, 300]);
  });

  it('reports only the existing side at the boundary', () => {
    expect(gapsAround(guides, guides[0]!).map((x) => x.distance)).toEqual([200]);
  });
});

describe('allGaps', () => {
  it('lists every consecutive gap per axis', () => {
    expect(allGaps(guides, 'h')).toEqual([
      { axis: 'h', from: 100, to: 300, distance: 200 },
      { axis: 'h', from: 300, to: 600, distance: 300 },
    ]);
    expect(allGaps(guides, 'v')).toHaveLength(1);
  });
});

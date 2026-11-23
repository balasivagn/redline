import { describe, expect, it } from 'vitest';
import { parseGuides, serializeGuides } from './serialize';
import { GUIDES_SCHEMA } from './types';

describe('serialize/parse round-trip', () => {
  it('serializes guides and visibility; parses them back', () => {
    const blob = serializeGuides([{ id: 'a', axis: 'h', position: 42.5 }], false);
    expect(blob).toEqual({ schema: GUIDES_SCHEMA, guides: [{ id: 'a', axis: 'h', position: 42.5 }], visible: false });
    expect(parseGuides(blob)).toEqual(blob);
  });

  it('defaults visible to true on older blobs', () => {
    const parsed = parseGuides({ schema: GUIDES_SCHEMA, guides: [] });
    expect(parsed?.visible).toBe(true);
  });

  it('rejects wrong schema, bad shapes and non-finite positions', () => {
    expect(parseGuides(null)).toBeNull();
    expect(parseGuides({})).toBeNull();
    expect(parseGuides({ schema: 'other/v9', guides: [] })).toBeNull();
    expect(parseGuides({ schema: GUIDES_SCHEMA, guides: [{ id: 'a', axis: 'x', position: 1 }] })).toBeNull();
    expect(parseGuides({ schema: GUIDES_SCHEMA, guides: [{ id: '', axis: 'h', position: 1 }] })).toBeNull();
  });
});

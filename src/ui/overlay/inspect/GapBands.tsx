import { fmtPx } from '../../../core/measure/geometry';
import type { GapBand } from '../../../core/inspect/spacing';

const BAND_BG =
  'repeating-linear-gradient(-45deg, color-mix(in srgb, var(--color-rl-accent-2) 22%, transparent) 0 4px, color-mix(in srgb, var(--color-rl-accent-2) 8%, transparent) 4px 8px)';

/**
 * Measured whitespace between a flex/grid element's children, drawn over the page the same
 * way the box-model bands are. Bands are viewport-space rects captured by the inspector —
 * pointer-events are off so they can never eat a pick click.
 */
export function GapBands({ bands }: { bands: readonly GapBand[] }) {
  return (
    <>
      {bands.map((b, i) => (
        <div
          key={i}
          data-rl-gap-band={b.axis}
          aria-hidden="true"
          className="pointer-events-none fixed flex items-center justify-center overflow-hidden"
          style={{ left: b.rect.x, top: b.rect.y, width: b.rect.width, height: b.rect.height, background: BAND_BG }}
        >
          {b.rect.width >= 14 && b.rect.height >= 11 && (
            <span className="font-mono text-[9px] leading-none text-rl-text" style={{ textShadow: '0 0 3px rgba(0,0,0,0.85)' }}>
              {fmtPx(b.value)}
            </span>
          )}
        </div>
      ))}
    </>
  );
}

import { BRAND_PATH, BRAND_VIEWBOX } from './brand-path.mjs';

/** Decorative: the containing control or heading supplies the accessible name. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox={BRAND_VIEWBOX} fill="currentColor"
      className="shrink-0 text-rl-accent" aria-hidden="true" focusable="false">
      <path d={BRAND_PATH} fillRule="evenodd" />
    </svg>
  );
}

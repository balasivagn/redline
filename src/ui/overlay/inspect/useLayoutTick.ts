import { useEffect, useState } from 'react';

/**
 * Bump on real layout shifts so previews/inspect data re-capture without polling:
 * a ResizeObserver on the watched elements plus a MutationObserver on the document.
 * Records originating inside our own shadow host are ignored — otherwise our own card
 * renders would retrigger the observer forever. Both paths funnel through one rAF, so a
 * burst of mutations costs a single re-render.
 *
 * `watch` must be a fixed-length list (pad with null) — it's spread into the effect deps.
 */
export function useLayoutTick(host: HTMLElement | null, watch: readonly (Element | null | undefined)[], active: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const bump = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setTick((t) => t + 1);
      });
    };
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(bump);
      for (const el of watch) if (el?.isConnected) ro.observe(el);
    }
    const mo = new MutationObserver((records) => {
      if (host && records.every((r) => r.target === host || host.contains(r.target))) return;
      bump();
    });
    mo.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open'],
    });
    return () => {
      mo.disconnect();
      ro?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, host, ...watch]);
  return tick;
}

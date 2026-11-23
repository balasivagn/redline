/**
 * Shared measured-panel layout for the overlay (design-pass layout contract).
 *
 * `OverlayLayoutProvider` keeps a registry of every floating panel — the toolbar anchor,
 * workspace palettes, the measure bar and the inspector — measures them as they mount and
 * resize, and hands each one a fixed-position style packed inside the available viewport
 * space (16 px inset, 12 px separation, the open drawer reserved on the right). Geometry
 * is pure: see ./pack.ts.
 *
 * Consumers call `useOverlayPanel({ id, corner, width?, maxHeight? })` and spread the
 * returned `{ ref, style }` onto their panel root (a div or any element). Without a
 * provider the hook degrades to plain corner anchoring, so panels stay testable in
 * isolation.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefCallback,
} from 'react';
import type { Corner } from '../../../core/settings';
import { cornerStyle } from '../geometry';
import { packPanels, type PackPanel } from './pack';

export interface OverlayPanelOptions {
  /** Stable, unique registration id ('toolbar', 'guides-panel', 'inspector', …). */
  id: string;
  /** Preferred viewport corner ('tl' | 'tr' | 'bl' | 'br'). */
  corner: Corner;
  /**
   * Declared width in CSS px — applied to the panel and used for packing. Omit it to let
   * the panel keep its natural (measured) width.
   */
  width?: number;
  /** Declared height cap in CSS px — the granted room never exceeds it. */
  maxHeight?: number;
  /**
   * The primary anchor (the main toolbar/pill): packs first at its corner and is never
   * relocated — every other panel routes around it.
   */
  anchor?: boolean;
}

export interface OverlayPanelHandle {
  /** Attach to the panel's root element (div or any element type). */
  ref: RefCallback<HTMLElement>;
  /** Fixed-position packed style for the panel root. */
  style: CSSProperties;
}

interface Entry {
  opts: OverlayPanelOptions;
  /** Registration generation — a stale cleanup must not remove a newer registration. */
  gen: number;
  order: number;
  el: HTMLElement | null;
  size: { width: number; height: number } | null;
}

interface OverlayLayoutValue {
  /** id → packed style; changes identity only when a placement actually moves. */
  styles: Readonly<Record<string, CSSProperties>>;
  register: (id: string, opts: OverlayPanelOptions, el: HTMLElement | null) => () => void;
}

const OverlayLayoutContext = createContext<OverlayLayoutValue | null>(null);

const measure = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { width: r.width, height: r.height };
};

const STYLE_KEYS: (keyof CSSProperties)[] = ['position', 'left', 'top', 'width', 'maxWidth', 'maxHeight'];

function sameStyles(a: Record<string, CSSProperties>, b: Record<string, CSSProperties>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const sa = a[k]!;
    const sb = b[k];
    if (!sb) return false;
    for (const key of STYLE_KEYS) if (sa[key] !== sb[key]) return false;
  }
  return true;
}

export interface OverlayLayoutProviderProps {
  children: ReactNode;
  /** Viewport inset for every panel edge (layout contract: 16). */
  inset?: number;
  /** Minimum separation between panels (layout contract: 12). */
  gap?: number;
  /** Width reserved on the right edge while the list drawer is open. */
  drawerWidth?: number;
}

export function OverlayLayoutProvider({ children, inset = 16, gap = 12, drawerWidth = 0 }: OverlayLayoutProviderProps) {
  const entries = useRef(new Map<string, Entry>());
  const order = useRef(0);
  const ro = useRef<ResizeObserver | null>(null);
  const [styles, setStyles] = useState<Record<string, CSSProperties>>({});

  const recompute = useCallback(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const panels: PackPanel[] = [];
    for (const [id, e] of entries.current) {
      if (!e.el || !e.size) continue;
      const width = e.opts.width ?? e.size.width;
      panels.push({ id, corner: e.opts.corner, width, height: e.size.height, maxHeight: e.opts.maxHeight, anchor: e.opts.anchor });
    }
    const placed = packPanels(panels, { viewport, inset, gap, drawerWidth });
    setStyles((prev) => {
      const next: Record<string, CSSProperties> = {};
      for (const [id, e] of entries.current) {
        const pl = placed.get(id);
        if (!pl) continue;
        const style: CSSProperties = { position: 'fixed', left: pl.left, top: pl.top, maxHeight: Math.max(0, pl.maxHeight) };
        // Only declared widths are applied — a width clamp would feed back into the
        // measurement and freeze the panel at a stale size.
        if (e.opts.width != null) style.width = e.opts.width;
        next[id] = style;
      }
      return sameStyles(prev, next) ? prev : next;
    });
  }, [inset, gap, drawerWidth]);
  const recomputeRef = useRef(recompute);
  recomputeRef.current = recompute;
  // Prop changes (drawer open/close, inset/gap) must repack too — registration and RO
  // alone don't fire then, and stale positions are exactly the collisions this prevents.
  useEffect(recompute, [recompute]);

  const remeasure = useCallback(() => {
    for (const e of entries.current.values()) if (e.el) e.size = measure(e.el);
    recomputeRef.current();
  }, []);

  const register = useCallback(
    (id: string, opts: OverlayPanelOptions, el: HTMLElement | null) => {
      const existing = entries.current.get(id);
      const gen = (existing?.gen ?? 0) + 1;
      const entry: Entry = { opts, gen, order: existing?.order ?? order.current++, el, size: el ? measure(el) : null };
      entries.current.set(id, entry);
      if (el) {
        if (!ro.current && typeof ResizeObserver !== 'undefined') ro.current = new ResizeObserver(remeasure);
        ro.current?.observe(el);
      }
      recomputeRef.current();
      return () => {
        if (entries.current.get(id)?.gen !== gen) return;
        entries.current.delete(id);
        if (el) ro.current?.unobserve(el);
        recomputeRef.current();
      };
    },
    [remeasure],
  );

  // Repack on viewport resize (panel-driven repacks happen via register/RO).
  useEffect(() => {
    const onResize = () => recomputeRef.current();
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => () => ro.current?.disconnect(), []);

  const value = useMemo<OverlayLayoutValue>(() => ({ styles, register }), [styles, register]);
  return <OverlayLayoutContext.Provider value={value}>{children}</OverlayLayoutContext.Provider>;
}

/**
 * Register a floating panel and get `{ ref, style }` for its root element. `corner` is a
 * preference — the provider may relocate the panel along the deterministic fallback order
 * or reduce `style.maxHeight` so it never collides with the toolbar, drawer or other
 * panels. Outside a provider the hook falls back to plain corner anchoring (16 px inset).
 */
export function useOverlayPanel(opts: OverlayPanelOptions): OverlayPanelHandle {
  const { id, corner, width, maxHeight, anchor } = opts;
  const register = useContext(OverlayLayoutContext)?.register;
  const styles = useContext(OverlayLayoutContext)?.styles;
  const [el, setEl] = useState<HTMLElement | null>(null);
  const ref = useCallback<RefCallback<HTMLElement>>((node) => setEl(node), []);

  useEffect(() => {
    if (!register) return;
    return register(id, { id, corner, width, maxHeight, anchor }, el);
  }, [register, id, corner, width, maxHeight, anchor, el]);

  const fallback = useMemo<CSSProperties>(
    () => ({
      position: 'fixed',
      ...cornerStyle(corner),
      ...(width != null ? { width } : {}),
      ...(maxHeight != null ? { maxHeight } : {}),
    }),
    [corner, width, maxHeight],
  );

  return { ref, style: styles?.[id] ?? fallback };
}

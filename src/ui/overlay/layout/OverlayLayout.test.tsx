/**
 * OverlayLayoutProvider + useOverlayPanel: registration, measured packing (stubbed
 * getBoundingClientRect), drawer reservation, fallback corner styling without a provider.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Corner } from '../../../core/settings';
import { OverlayLayoutProvider, useOverlayPanel, type OverlayPanelOptions } from './OverlayLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setViewport(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
}

/** Panel stub: a div carrying data-size="WxH" that the measure spy reads. */
function Panel({ opts }: { opts: OverlayPanelOptions & { w: number; h: number } }) {
  const { ref, style } = useOverlayPanel(opts);
  return <div ref={ref} data-panel={opts.id} data-size={`${opts.w}x${opts.h}`} style={style} />;
}

let mount: HTMLDivElement;
let root: Root;
let rectSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  document.body.innerHTML = '';
  mount = document.createElement('div');
  document.body.appendChild(mount);
  setViewport(1280, 800);
  rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [w = 0, h = 0] = (this.dataset?.size ?? '0x0').split('x').map(Number);
    return { x: 0, y: 0, width: w, height: h, left: 0, top: 0, right: w, bottom: h, toJSON() {} } as DOMRect;
  });
});

afterEach(() => {
  act(() => root?.unmount());
  rectSpy.mockRestore();
  document.body.innerHTML = '';
});

const styleOf = (id: string) => (mount.querySelector(`[data-panel="${id}"]`) as HTMLElement).style;

describe('useOverlayPanel without a provider', () => {
  it('falls back to plain corner anchoring at the contract inset', () => {
    root = createRoot(mount);
    act(() => {
      root.render(<Panel opts={{ id: 'p', corner: 'br', width: 320, maxHeight: 560, w: 320, h: 400 }} />);
    });
    const s = styleOf('p');
    expect(s.position).toBe('fixed');
    expect(s.right).toBe('16px');
    expect(s.bottom).toBe('16px');
    expect(s.width).toBe('320px');
    expect(s.maxHeight).toBe('560px');
  });
});

describe('OverlayLayoutProvider', () => {
  const render = (children: React.ReactNode, props: { drawerWidth?: number } = {}) =>
    act(() => {
      root.render(<OverlayLayoutProvider {...props}>{children}</OverlayLayoutProvider>);
    });

  beforeEach(() => {
    root = createRoot(mount);
  });

  it('packs the anchor at its corner and stacks a same-corner panel above it', () => {
    render(
      <>
        <Panel opts={{ id: 'palette', corner: 'br', w: 300, h: 80 }} />
        <Panel opts={{ id: 'toolbar', corner: 'br', anchor: true, w: 340, h: 44 }} />
      </>,
    );
    const t = styleOf('toolbar');
    const p = styleOf('palette');
    expect(parseFloat(t.left)).toBe(1280 - 16 - 340);
    expect(parseFloat(t.top)).toBe(800 - 16 - 44);
    // palette bottom edge = toolbar top − 12 gap
    expect(parseFloat(p.top)).toBe(800 - 16 - 44 - 12 - 80);
  });

  it('relocates a colliding panel to a fallback corner', () => {
    render(
      <>
        <Panel opts={{ id: 'toolbar', corner: 'br', anchor: true, w: 340, h: 44 }} />
        <Panel opts={{ id: 'tall', corner: 'br', w: 300, h: 700 }} />
        <Panel opts={{ id: 'late', corner: 'br', w: 300, h: 200 }} />
      </>,
    );
    const s = styleOf('late');
    // 'br' column full → the deterministic fallback lands the panel at 'bl'
    expect(parseFloat(s.left)).toBe(16);
    expect(parseFloat(s.top)).toBe(800 - 16 - 200);
  });

  it('reserves the drawer width on the right edge', () => {
    render(
      <>
        <Panel opts={{ id: 'toolbar', corner: 'br', anchor: true, w: 340, h: 44 }} />
        <Panel opts={{ id: 'toggle', corner: 'tr', w: 90, h: 28 }} />
      </>,
      { drawerWidth: 380 },
    );
    expect(parseFloat(styleOf('toolbar').left)).toBe(1280 - 16 - 380 - 340);
    expect(parseFloat(styleOf('toggle').left)).toBe(1280 - 16 - 380 - 90);
  });

  it('hands back a reduced maxHeight on a constrained viewport', () => {
    setViewport(1280, 400);
    render(
      <>
        <Panel opts={{ id: 'toolbar', corner: 'br', anchor: true, w: 340, h: 44 }} />
        <Panel opts={{ id: 'inspector', corner: 'br', width: 320, maxHeight: 560, w: 320, h: 560 }} />
      </>,
    );
    const s = styleOf('inspector');
    // Nothing fits 560px in 400px of viewport — the packer grants the tallest room left,
    // which is an empty fallback column (full available height), not the toolbar's corner.
    const granted = parseFloat(s.maxHeight);
    expect(granted).toBe(400 - 32);
    expect(parseFloat(s.top)).toBe(16);
    expect(parseFloat(s.left)).toBe(16); // 'bl' — same-side fallback
    expect(s.width).toBe('320px');
  });

  it('repacks when a panel unmounts', () => {
    const App = ({ show }: { show: boolean }) => (
      <OverlayLayoutProvider>
        <Panel opts={{ id: 'toolbar', corner: 'br', anchor: true, w: 340, h: 44 }} />
        {show && <Panel opts={{ id: 'palette', corner: 'br', w: 300, h: 80 }} />}
      </OverlayLayoutProvider>
    );
    act(() => root.render(<App show />));
    expect(mount.querySelector('[data-panel="palette"]')).toBeTruthy();
    act(() => root.render(<App show={false} />));
    expect(mount.querySelector('[data-panel="palette"]')).toBeNull();
    expect(styleOf('toolbar').top).toBe(`${800 - 16 - 44}px`);
  });
});

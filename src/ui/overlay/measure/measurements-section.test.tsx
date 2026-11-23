/**
 * The Attach ▸ picker must render in flow below the action row — previously it was an
 * `absolute bottom-full` popup that the comment box's overflow-hidden clipped once it held
 * >=2 rows, leaving the top rows unclickable. Also covers keyboard access: rows are real
 * buttons, Escape closes the picker without propagating to the box's cancel handler.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildManualPoints } from '../../../core/measure/capture';
import type { Measurement } from '../../../core/measure/schema';
import { MeasurementsSection } from './MeasurementsSection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let mount: HTMLDivElement;
let root: Root;

const session = () => [buildManualPoints({ x: 0, y: 0 }, { x: 40, y: 30 }), buildManualPoints({ x: 100, y: 100 }, { x: 120, y: 150 })];
const attached = () => [buildManualPoints({ x: 5, y: 5 }, { x: 15, y: 25 })];

function render(sessionList: Measurement[] = session(), attachedList: Measurement[] = attached()) {
  const all = [...sessionList, ...attachedList];
  const calls = { attach: [] as Measurement[], detach: [] as string[], measure: 0 };
  act(() => {
    root.render(
      <MeasurementsSection
        attached={attachedList}
        session={sessionList}
        indexOf={(id) => all.findIndex((m) => m.id === id)}
        onAttach={(m) => calls.attach.push(m)}
        onDetach={(id) => calls.detach.push(id)}
        onMeasure={() => calls.measure++}
        onPatch={() => {}}
        onShot={() => {}}
      />,
    );
  });
  return calls;
}

const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
const escKey = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

const section = () => mount.querySelector('[data-rl-measurements]')!;
const attachToggle = () => {
  const btn = [...section().querySelectorAll('button')].find((b) => b.textContent?.startsWith('Attach ▸'));
  if (!btn) throw new Error('Attach ▸ button not found');
  return btn as HTMLButtonElement;
};
const picker = () => section().querySelector('ul[aria-label="Session measurements to attach"]');
const pickerRows = () => [...(picker()?.querySelectorAll('button') ?? [])];

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  mount = document.createElement('div');
  host.appendChild(mount);
  root = createRoot(mount);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('Attach ▸ picker', () => {
  it('renders the choices in flow below the action row (no absolute/bottom-full popup)', () => {
    render();
    const toggle = attachToggle();
    click(toggle);

    const list = picker();
    expect(list).toBeTruthy();
    expect(pickerRows()).toHaveLength(2);
    // Regression: the old popup used `absolute` + `bottom-full` and was clipped by the
    // comment box's overflow-hidden once it had >=2 rows.
    expect(list!.className).not.toMatch(/\babsolute\b/);
    expect(list!.className).not.toMatch(/\bbottom-full\b/);
    // In flow and below the toggle's action row — later in document order.
    expect(toggle.compareDocumentPosition(list!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('wires aria-expanded/aria-controls to the list', () => {
    render();
    const toggle = attachToggle();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(picker()!.id);
  });

  it('a click on the second row attaches that measurement and closes the picker', () => {
    const sessionList = session();
    const calls = render(sessionList);
    click(attachToggle());
    const rows = pickerRows();
    expect(rows).toHaveLength(2);
    expect(rows[1]!.tagName).toBe('BUTTON'); // keyboard-activatable without a roving tabindex

    click(rows[1]!);
    expect(calls.attach).toEqual([sessionList[1]]);
    expect(picker()).toBeNull();
    expect(attachToggle().getAttribute('aria-expanded')).toBe('false');
    expect(attachToggle().textContent).toContain('Attach ▸ 2'); // count from props; parent owns session state
  });

  it('Escape closes the picker, refocuses the toggle, and does not reach later key handlers', () => {
    render();
    click(attachToggle());
    expect(picker()).toBeTruthy();

    // Simulates CommentBox's window-capture keydown, registered AFTER this section's mount
    // listener (React runs child effects first), exactly like in the real overlay.
    const boxLevel = vi.fn();
    window.addEventListener('keydown', boxLevel, true);
    try {
      escKey();
      expect(boxLevel).not.toHaveBeenCalled();
      expect(picker()).toBeNull();
      expect(document.activeElement).toBe(attachToggle());
    } finally {
      window.removeEventListener('keydown', boxLevel, true);
    }
  });

  it('Escape passes through while the box is suspended (inert) for measuring', () => {
    render();
    click(attachToggle());
    host.setAttribute('inert', ''); // box suspended — Esc belongs to the measure flow
    const boxLevel = vi.fn();
    window.addEventListener('keydown', boxLevel, true);
    try {
      escKey();
      expect(boxLevel).toHaveBeenCalledOnce();
      expect(picker()).toBeTruthy(); // stays put; the measure flow owns Esc
    } finally {
      host.removeAttribute('inert');
      window.removeEventListener('keydown', boxLevel, true);
    }
  });

  it('Escape with the picker closed passes through to the box', () => {
    render();
    const boxLevel = vi.fn();
    window.addEventListener('keydown', boxLevel, true);
    try {
      escKey();
      expect(boxLevel).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('keydown', boxLevel, true);
    }
  });
});

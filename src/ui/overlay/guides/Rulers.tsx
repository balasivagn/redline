/**
 * Viewport rulers (document coordinates — they scroll with the page). Canvas-drawn ticks and
 * labels; a marker follows the pointer. Dragging out of a ruler creates a guide, Figma-style.
 * Colours are literals matching the rl-* tokens because canvas can't take Tailwind classes.
 */
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { fmtPx } from '../../../core/measure/geometry';
import type { GuideAxis } from '../../../core/guides/types';
import { useViewportTick } from '../hooks';

export const RULER_SIZE = 20;

const BG = 'rgba(17,18,20,0.92)';
const HAIRLINE = '#2c2f36';
const TICK = '#4a4f5a';
const LABEL = '#9aa0ab';
const ACCENT = '#e5484d';

const MAJOR = 100; // labelled tick spacing, document CSS px
const MINOR = 20;

function drawRuler(
  canvas: HTMLCanvasElement | null,
  axis: 'x' | 'y',
  scroll: number,
  len: number,
  pointer: number | null,
): void {
  if (!canvas) return;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return; // non-DOM test environments
  }
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = axis === 'x' ? len : RULER_SIZE;
  const h = axis === 'x' ? RULER_SIZE : len;
  if (w <= 0 || h <= 0) return;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);

  // inner hairline
  ctx.strokeStyle = HAIRLINE;
  ctx.beginPath();
  if (axis === 'x') {
    ctx.moveTo(0, RULER_SIZE - 0.5);
    ctx.lineTo(w, RULER_SIZE - 0.5);
  } else {
    ctx.moveTo(RULER_SIZE - 0.5, 0);
    ctx.lineTo(RULER_SIZE - 0.5, h);
  }
  ctx.stroke();

  const first = Math.floor(scroll / MINOR) * MINOR;
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.strokeStyle = TICK;
  ctx.beginPath();
  const majors: number[] = [];
  for (let docV = first; docV <= scroll + len; docV += MINOR) {
    const p = docV - scroll + 0.5;
    const major = docV % MAJOR === 0;
    if (major) majors.push(docV);
    const t = major ? 11 : 5;
    if (axis === 'x') {
      ctx.moveTo(p, RULER_SIZE);
      ctx.lineTo(p, RULER_SIZE - t);
    } else {
      ctx.moveTo(RULER_SIZE, p);
      ctx.lineTo(RULER_SIZE - t, p);
    }
  }
  ctx.stroke();

  ctx.fillStyle = LABEL;
  for (const docV of majors) {
    const p = docV - scroll;
    const text = fmtPx(docV);
    if (axis === 'x') {
      ctx.fillText(text, p + 3, 9);
    } else {
      ctx.save();
      ctx.translate(8, p - 3);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }

  // pointer marker
  if (pointer !== null && pointer >= 0 && pointer <= len) {
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    if (axis === 'x') {
      ctx.moveTo(pointer - 4, 0);
      ctx.lineTo(pointer + 4, 0);
      ctx.lineTo(pointer, 6);
    } else {
      ctx.moveTo(0, pointer - 4);
      ctx.lineTo(0, pointer + 4);
      ctx.lineTo(6, pointer);
    }
    ctx.fill();
  }
}

interface Props {
  /** Viewport pointer position for the ruler markers. */
  pointer: { x: number; y: number } | null;
  /** Primary-button press on a ruler — start creating a guide of `axis` by dragging. */
  onCreate?: (axis: GuideAxis, e: ReactPointerEvent) => void;
}

export function Rulers({ pointer, onCreate }: Props) {
  const tick = useViewportTick(); // redraw on scroll/resize
  void tick;
  const topRef = useRef<HTMLCanvasElement>(null);
  const leftRef = useRef<HTMLCanvasElement>(null);
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  useEffect(() => {
    drawRuler(topRef.current, 'x', window.scrollX + RULER_SIZE, vw - RULER_SIZE, pointer ? pointer.x - RULER_SIZE : null);
    drawRuler(leftRef.current, 'y', window.scrollY + RULER_SIZE, vh - RULER_SIZE, pointer ? pointer.y - RULER_SIZE : null);
  });

  return (
    <>
      <canvas
        ref={topRef}
        data-rl-ruler="top"
        className="pointer-events-auto fixed top-0 cursor-ns-resize"
        style={{ left: RULER_SIZE, width: vw - RULER_SIZE, height: RULER_SIZE }}
        onPointerDown={(e) => {
          if (e.button === 0) onCreate?.('h', e);
        }}
      />
      <canvas
        ref={leftRef}
        data-rl-ruler="left"
        className="pointer-events-auto fixed left-0 cursor-ew-resize"
        style={{ top: RULER_SIZE, width: RULER_SIZE, height: vh - RULER_SIZE }}
        onPointerDown={(e) => {
          if (e.button === 0) onCreate?.('v', e);
        }}
      />
      <div
        data-rl-ruler="corner"
        className="fixed top-0 left-0"
        style={{ width: RULER_SIZE, height: RULER_SIZE, background: BG, borderRight: `1px solid ${HAIRLINE}`, borderBottom: `1px solid ${HAIRLINE}` }}
      />
    </>
  );
}

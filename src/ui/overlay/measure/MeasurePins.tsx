import { useEffect, useMemo, useRef, useState } from 'react';
import type { Measurement } from '../../../core/measure/schema';
import { guidesForMeasurement, chipAnchor } from '../../../core/measure/guides';
import { targetsMatchSnapshot } from '../../../core/measure/capture';
import { headline, valueLabel, measurementLines } from '../../../core/measure/format';
import { writeClipboard } from '../../list/copy';
import { useHost } from '../context';
import { fmtPx } from '../../../core/measure/geometry';
import { positionBox } from '../geometry';
import { useViewportTick } from '../hooks';
import { MeasureGuides } from './MeasureGuides';

interface Props {
  measurements: Measurement[];
  /** Stable 0-based index for chip labels. */
  indexOf: (id: string) => number;
  onUpdate: (id: string, patch: Partial<Measurement>) => void;
  onRemove: (id: string) => void;
  /** Retake the annotated screenshot for this measurement. */
  onShot?: (m: Measurement) => void;
}

/**
 * Session pins ∪ measurements staged on the open draft (in-box measure results and an opened
 * finding's saved measurements), deduped by id — the draft copy wins since it's the one being edited.
 */
export function mergeMeasurements(session: Measurement[], draft: Measurement[]): Measurement[] {
  if (draft.length === 0) return session;
  const draftIds = new Set(draft.map((m) => m.id));
  return [...session.filter((m) => !draftIds.has(m.id)), ...draft];
}

/**
 * On-page measurement evidence: frozen guide geometry (document coords → current scroll),
 * numbered chips, and an editor card for the desired value / shot retry / removal.
 */
export function MeasurePins({ measurements, indexOf, onUpdate, onRemove, onShot }: Props) {
  const tick = useViewportTick();
  const [openId, setOpenId] = useState<string | null>(null);
  const host = useHost();
  const chips = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (!openId) return;
    host?.setAttribute('data-rl-measure-card-open', '');
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpenId(null);
      chips.current.get(openId)?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      host?.removeAttribute('data-rl-measure-card-open');
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openId, host]);
  const scroll = { x: window.scrollX, y: window.scrollY };

  // A pinned measurement is a frozen snapshot; if its targets moved/changed since then the
  // guides no longer sit on the measured elements — flag the pin as historical, not silently off.
  const stale = useMemo(() => {
    const s = new Set<string>();
    for (const m of measurements) {
      if (m.source === 'dom' && !targetsMatchSnapshot(m)) s.add(m.id);
    }
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measurements, tick]);

  const open = measurements.find((m) => m.id === openId);

  return (
    <>
      {measurements.map((m) => (
        <MeasureGuides key={m.id} guides={guidesForMeasurement(m, scroll)} dimmed={stale.has(m.id)} />
      ))}
      {measurements.map((m) => {
        const at = chipAnchor(m, scroll);
        const n = indexOf(m.id) + 1;
        const isStale = stale.has(m.id);
        return (
          <button
            key={`chip-${m.id}`}
            ref={(el) => { if (el) chips.current.set(m.id, el); else chips.current.delete(m.id); }}
            type="button"
            onClick={() => setOpenId(openId === m.id ? null : m.id)}
            className={`pointer-events-auto fixed flex h-5 min-w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border px-1 font-mono text-[10px] font-semibold shadow-md transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-white ${isStale ? 'border-amber-300/70 bg-amber-600/80 text-white' : 'border-white/60 bg-rl-accent text-white'}`}
            style={{ left: at.x, top: at.y, zIndex: 1 }}
            aria-label={`Measurement ${n}: ${headline(m)}${isStale ? ' (target moved — historical evidence)' : ''}`}
            title={`M${n} — ${headline(m)}${isStale ? ' · target moved/changed — evidence is historical' : ''}`}
          >
            M{n}
          </button>
        );
      })}
      {open && (
        <MeasureCard
          key={open.id}
          m={open}
          n={indexOf(open.id) + 1}
          scroll={scroll}
          onClose={() => setOpenId(null)}
          onSetDesired={(v) => onUpdate(open.id, { desired: v })}
          onDelete={() => {
            onRemove(open.id);
            setOpenId(null);
          }}
          onShot={onShot ? () => onShot(open) : undefined}
        />
      )}
    </>
  );
}

function MeasureCard({
  m,
  n,
  scroll,
  onClose,
  onSetDesired,
  onDelete,
  onShot,
}: {
  m: Measurement;
  n: number;
  scroll: { x: number; y: number };
  onClose: () => void;
  onSetDesired: (v: number | undefined) => void;
  onDelete: () => void;
  onShot?: () => void;
}) {
  const at = chipAnchor(m, scroll);
  const vp = { width: window.innerWidth, height: window.innerHeight };
  const pos = positionBox({ x: at.x - 4, y: at.y - 4, width: 8, height: 8 }, { width: 300, height: 190 }, vp, { gap: 8 });
  const [desired, setDesired] = useState(m.desired !== undefined ? String(m.desired) : '');
  const [copyStatus, setCopyStatus] = useState('');

  const shotLine = useMemo(() => {
    if (m.shot) {
      if (m.shot.status === 'ok') return `📷 attached (${m.shot.width}×${m.shot.height})`;
      if (m.shot.status === 'moved') return '⚠ 📷 geometry moved during capture — kept, flagged';
      return '⚠ screenshot failed';
    }
    return m.note?.startsWith('screenshot') ? `⚠ ${m.note}` : 'no screenshot';
  }, [m]);

  return (
    <div className="pointer-events-auto fixed w-[300px] rounded-lg border border-rl-line bg-rl-ink p-3 text-xs text-rl-text shadow-xl" style={{ left: pos.left, top: pos.top }}>
      <div className="mb-1 flex items-center gap-2">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rl-accent px-1 font-mono text-[10px] font-semibold text-white">M{n}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-rl-muted" title={headline(m)}>
          {headline(m)}
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-rl-muted hover:bg-rl-ink-2">
          ✕
        </button>
      </div>
      <div className="mb-2 flex items-center gap-2">
        <span className="rounded bg-rl-accent/15 px-1.5 py-0.5 font-mono text-[13px] font-semibold text-rl-text">{valueLabel(m)} px</span>
        <span className="text-rl-muted">observed · CSS px</span>
      </div>
      <label className="mb-2 flex items-center gap-2">
        <span className="text-rl-muted">desired</span>
        <input
          type="number"
          step="any"
          value={desired}
          placeholder="—"
          onChange={(e) => {
            setDesired(e.target.value);
            const v = e.target.value === '' ? undefined : Number(e.target.value);
            if (v === undefined || Number.isFinite(v)) onSetDesired(v);
          }}
          className="w-20 rounded-md border border-rl-line bg-rl-ink-2 px-2 py-1 font-mono text-rl-text outline-none focus:border-rl-accent"
          aria-label="Desired value in CSS px"
        />
        <span className="text-rl-muted">px (yours, not measured)</span>
      </label>
      <div className="mb-2 truncate text-rl-muted" title={shotLine}>
        {shotLine}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="rounded-md px-2 py-1 text-rl-text hover:bg-rl-ink-2" onClick={() => {
          void writeClipboard(measurementLines(m, m.shot?.path).join('\n')).then(() => setCopyStatus('Copied measurement'), () => setCopyStatus('Copy failed'));
        }}>Copy</button>
        {onShot && (
          <button type="button" onClick={onShot} className="rounded-md px-2 py-1 text-rl-text hover:bg-rl-ink-2">
            📷 {m.shot ? 'Retake' : 'Capture'}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onDelete} className="rounded-md px-2 py-1 text-rl-accent hover:bg-rl-accent/10">
          Delete
        </button>
      </div>
      <span role="status" className="sr-only">{copyStatus}</span>
    </div>
  );
}

import { useEffect, useId, useRef, useState } from 'react';
import type { Measurement } from '../../../core/measure/schema';
import { headline, valueLabel } from '../../../core/measure/format';

interface Props {
  /** Measurements attached to this finding. */
  attached: Measurement[];
  /** Pinned session measurements not yet attached (attach candidates). */
  session: Measurement[];
  indexOf: (id: string) => number;
  onAttach: (m: Measurement) => void;
  onDetach: (id: string) => void;
  /** Enter measure mode from the comment box; new pins auto-attach here. */
  onMeasure: () => void;
  /** Merge a patch into an attached measurement (desired value, shot result). */
  onPatch: (id: string, patch: Partial<Measurement>) => void;
  /** Retake the annotated screenshot for an attached measurement. */
  onShot: (m: Measurement) => void;
}

/** Comment-box section: attached measurement evidence + attach picker + "Measure" entry point. */
export function MeasurementsSection({ attached, session, indexOf, onAttach, onDetach, onMeasure, onPatch, onShot }: Props) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const sectionRef = useRef<HTMLDivElement>(null);
  const attachBtnRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef(open);
  openRef.current = open;

  // Escape closes the picker without cancelling the comment. Registered on mount — child
  // effects run before CommentBox's own window keydown listener, so this capture handler
  // is first in line and stopImmediatePropagation keeps Esc from reaching the box's cancel.
  // While the box is suspended (inert) for on-page measuring, Esc belongs to the measure flow.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !openRef.current) return;
      if (sectionRef.current?.closest('[inert]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(false);
      attachBtnRef.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div ref={sectionRef} className="border-t border-black/10 px-3 py-1.5" data-rl-measurements>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onMeasure();
          }}
          title="Measure elements/points and attach the evidence to this comment"
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-rl-accent hover:bg-rl-accent/10 focus-visible:ring-2 focus-visible:ring-rl-accent focus-visible:outline-none"
        >
          📏 Measure
        </button>
        {attached.length > 0 && (
          <span className="text-xs text-black/50">
            {attached.length} attached
          </span>
        )}
        <span className="flex-1" />
        {session.length > 0 && (
          <button
            ref={attachBtnRef}
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={listId}
            className="rounded-md px-1.5 py-1 text-xs text-black/60 hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-rl-accent focus-visible:outline-none"
          >
            Attach ▸ {session.length}
          </button>
        )}
      </div>
      {open && session.length > 0 && (
        <ul
          id={listId}
          aria-label="Session measurements to attach"
          className="mt-1 max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-black/10 bg-black/[0.02] py-1"
        >
          {session.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  onAttach(m);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-rl-paper-text hover:bg-black/5 focus-visible:bg-black/5 focus-visible:outline-none"
              >
                <span className="shrink-0 rounded-full bg-rl-accent/15 px-1.5 font-mono text-[10px] font-semibold text-rl-accent">
                  M{indexOf(m.id) + 1}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono">{headline(m)}</span>
                <span className="shrink-0 font-mono font-semibold">{valueLabel(m)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {attached.length > 0 && (
        <ul className="mt-1 space-y-1">
          {attached.map((m) => (
            <AttachedRow key={m.id} m={m} n={indexOf(m.id) + 1} onPatch={onPatch} onDetach={onDetach} onShot={onShot} />
          ))}
        </ul>
      )}
    </div>
  );
}

function shotLine(m: Measurement): string | null {
  if (m.shot) {
    if (m.shot.status === 'ok') return `📷 ${m.shot.width}×${m.shot.height}`;
    if (m.shot.status === 'moved') return '⚠ 📷 geometry moved during capture';
    return '⚠ 📷 failed';
  }
  return m.note?.startsWith('screenshot') || m.note?.startsWith('targets') ? `⚠ ${m.note}` : null;
}

function AttachedRow({ m, n, onPatch, onDetach, onShot }: { m: Measurement; n: number; onPatch: Props['onPatch']; onDetach: Props['onDetach']; onShot: Props['onShot'] }) {
  const shot = shotLine(m);
  return (
    <li className="rounded-md px-1 py-0.5 text-xs hover:bg-black/[0.03]">
      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded-full bg-rl-accent/15 px-1.5 font-mono text-[10px] font-semibold text-rl-accent">
          M{n}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-black/70" title={headline(m)}>
          {headline(m)}
        </span>
        <span className="shrink-0 font-mono font-semibold" title="Observed (CSS px)">{valueLabel(m)}</span>
        <button
          type="button"
          onClick={() => onDetach(m.id)}
          aria-label={`Detach measurement M${n}`}
          title="Detach (keeps the pin on the page)"
          className="shrink-0 rounded p-0.5 text-black/40 hover:bg-black/5 hover:text-rl-accent"
        >
          ✕
        </button>
      </div>
      <div className="mt-0.5 flex items-center gap-2 pl-6">
        <label className="flex items-center gap-1 text-black/50">
          desired
          <input
            type="number"
            step="any"
            value={m.desired ?? ''}
            placeholder="—"
            aria-label={`Desired value for M${n} (CSS px)`}
            onChange={(e) => {
              const v = e.target.value === '' ? undefined : Number(e.target.value);
              if (v === undefined || Number.isFinite(v)) onPatch(m.id, { desired: v });
            }}
            className="w-14 rounded border border-black/15 bg-white/60 px-1 py-0.5 font-mono text-[11px] outline-none focus:border-rl-accent"
          />
        </label>
        {shot && (
          <span className="min-w-0 flex-1 truncate text-black/50" title={shot}>
            {shot}
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => onShot(m)}
          title={m.shot ? 'Retake annotated screenshot' : 'Capture annotated screenshot'}
          className="shrink-0 rounded px-1 py-0.5 text-black/40 hover:bg-black/5 hover:text-rl-accent"
        >
          📷
        </button>
      </div>
    </li>
  );
}

/**
 * Guides control bar — placement mode, numeric placement, snap/distances/visibility toggles,
 * undo/redo, delete-selected, clear. Pure view: every action is a callback prop.
 */
import { useState, type CSSProperties, type Ref } from 'react';
import { fmtPx } from '../../../core/measure/geometry';
import type { AlignmentGuide, GuideAxis } from '../../../core/guides/types';

export type GuidePlacement = 'both' | 'h' | 'v';
export type GuideLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface Props {
  /** Packed position from the shared overlay layout (keeps the palette clear of the toolbar/drawer). */
  panelRef?: Ref<HTMLDivElement>;
  panelStyle?: CSSProperties;
  placement: GuidePlacement;
  onPlacement: (p: GuidePlacement) => void;
  snapOn: boolean;
  onSnapOn: (on: boolean) => void;
  showGaps: boolean;
  onShowGaps: (on: boolean) => void;
  visible: boolean;
  onVisible: (on: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  selected: AlignmentGuide | null;
  onDeleteSelected: () => void;
  onClear: () => void;
  onAdd: (axis: GuideAxis, position: number) => void;
  onClose: () => void;
  /** Initial-load state of the persistence adapter — surfaced for status + observability. */
  loadStatus?: GuideLoadStatus;
  /** The last committed write rejected — flagged so sync trouble is never silent. */
  saveFailed?: boolean;
}

function Chip({ active, label, title, onClick, disabled }: { active?: boolean; label: string; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={title}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-md px-2 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'bg-rl-accent text-white' : 'text-rl-text hover:bg-rl-ink-2'
      }`}
    >
      {label}
    </button>
  );
}

function PosInput({ axis, onAdd }: { axis: GuideAxis; onAdd: (axis: GuideAxis, position: number) => void }) {
  const [text, setText] = useState('');
  const submit = () => {
    const n = Number.parseFloat(text);
    if (!Number.isFinite(n)) return;
    onAdd(axis, n);
    setText('');
  };
  return (
    <label className="flex items-center gap-1 text-rl-muted">
      {axis === 'v' ? 'x' : 'y'}
      <input
        type="number"
        min={0}
        step={1}
        value={text}
        aria-label={axis === 'v' ? 'Vertical guide position' : 'Horizontal guide position'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        className="w-16 rounded-md border border-rl-line bg-rl-ink-2 px-1.5 py-1 font-mono text-rl-text outline-none focus:border-rl-accent"
      />
      <button
        type="button"
        aria-label={axis === 'v' ? 'Add vertical guide' : 'Add horizontal guide'}
        title={axis === 'v' ? 'Add vertical guide at x' : 'Add horizontal guide at y'}
        onClick={submit}
        className="rounded-md px-1.5 py-1 text-rl-text hover:bg-rl-ink-2"
      >
        +
      </button>
    </label>
  );
}

export function GuidesPanel(p: Props) {
  const hint = p.selected
    ? `sel ${p.selected.axis === 'v' ? 'x' : 'y'} ${fmtPx(p.selected.position)}`
    : p.loadStatus === 'loading'
      ? 'syncing saved guides…'
      : p.loadStatus === 'error'
        ? 'saved guides unavailable — edits stay in memory'
        : p.saveFailed
          ? 'save failed — changes kept in memory'
          : 'click to place · drag from ruler · drag line to move';
  return (
    <div
      data-rl-guides-panel=""
      data-rl-guides-load={p.loadStatus}
      {...(p.saveFailed ? { 'data-rl-guides-save-error': '' } : {})}
      ref={p.panelRef}
      style={p.panelStyle}
      className="rl-panel pointer-events-auto fixed flex flex-col gap-1 p-1.5 text-xs"
    >
      <div className="flex items-center gap-0.5">
        <span className="px-1 font-medium">Guides</span>
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip active={p.placement === 'both'} label="✛" title="Place horizontal and vertical guides" onClick={() => p.onPlacement('both')} />
        <Chip active={p.placement === 'h'} label="─" title="Place horizontal guides" onClick={() => p.onPlacement('h')} />
        <Chip active={p.placement === 'v'} label="│" title="Place vertical guides" onClick={() => p.onPlacement('v')} />
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip active={p.snapOn} label="⌇" title="Snap to element edges" onClick={() => p.onSnapOn(!p.snapOn)} />
        <Chip active={p.showGaps} label="↔" title="Show distances between guides" onClick={() => p.onShowGaps(!p.showGaps)} />
        <Chip active={p.visible} label="👁" title={p.visible ? 'Hide guides' : 'Show guides'} onClick={() => p.onVisible(!p.visible)} />
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip label="↶" title="Undo" onClick={p.onUndo} disabled={!p.canUndo} />
        <Chip label="↷" title="Redo" onClick={p.onRedo} disabled={!p.canRedo} />
        <Chip label="🗑" title="Delete selected guide" onClick={p.onDeleteSelected} disabled={!p.selected} />
        <Chip label="⌫" title="Clear all guides" onClick={p.onClear} />
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip label="✕" title="Close guides" onClick={p.onClose} />
      </div>
      <div className="flex items-center gap-2 px-1">
        <PosInput axis="v" onAdd={p.onAdd} />
        <PosInput axis="h" onAdd={p.onAdd} />
        <span className="truncate font-mono text-rl-muted">{hint}</span>
      </div>
    </div>
  );
}

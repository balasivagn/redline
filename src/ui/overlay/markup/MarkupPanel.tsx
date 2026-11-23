/**
 * Markup control bar — tool choice, color + width, undo/redo, delete-selected, clear-all.
 * Pure view: every action is a callback prop.
 */
import type { CSSProperties, Ref } from 'react';

export type MarkupPanelTool = 'select' | 'pen' | 'arrow' | 'region';

export const MARKUP_COLORS = ['#e5484d', '#f5a524', '#30a46c', '#4c9aff', '#ffffff'] as const;
export const MARKUP_WIDTHS = [
  { label: 'S', value: 2 },
  { label: 'M', value: 4 },
  { label: 'L', value: 7 },
] as const;

const TOOLS: { id: MarkupPanelTool; label: string; title: string }[] = [
  { id: 'select', label: '⇱', title: 'Select a markup stroke' },
  { id: 'pen', label: '✎', title: 'Pen — freehand draw' },
  { id: 'arrow', label: '↗', title: 'Arrow — drag to draw' },
  { id: 'region', label: '▭', title: 'Region shot — drag a box, download PNG' },
];

interface Props {
  /** Packed position from the shared overlay layout (keeps the palette clear of the toolbar/drawer). */
  panelRef?: Ref<HTMLDivElement>;
  panelStyle?: CSSProperties;
  tool: MarkupPanelTool;
  onTool: (t: MarkupPanelTool) => void;
  color: string;
  onColor: (c: string) => void;
  width: number;
  onWidth: (w: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasSelection: boolean;
  onDeleteSelected: () => void;
  onClear: () => void;
  onClose: () => void;
  /** Status line under the buttons (drawing paused, count, etc.). */
  hint: string;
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

export function MarkupPanel(p: Props) {
  return (
    <div
      data-rl-markup-panel=""
      role="toolbar"
      aria-label="Markup tools"
      ref={p.panelRef}
      style={p.panelStyle}
      className="rl-panel pointer-events-auto fixed flex flex-col gap-1 p-1.5 text-xs"
    >
      <div className="flex items-center gap-0.5">
        <span className="px-1 font-medium">Markup</span>
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        {TOOLS.map((t) => (
          <Chip key={t.id} active={p.tool === t.id} label={t.label} title={t.title} onClick={() => p.onTool(t.id)} />
        ))}
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        {MARKUP_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Markup color ${c}`}
            aria-pressed={p.color === c}
            title={c}
            onClick={() => p.onColor(c)}
            className={`h-4 w-4 rounded-full border ${p.color === c ? 'scale-110 border-white' : 'border-rl-line'}`}
            style={{ background: c }}
          />
        ))}
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        {MARKUP_WIDTHS.map((w) => (
          <Chip key={w.value} active={p.width === w.value} label={w.label} title={`Stroke width ${w.value}px`} onClick={() => p.onWidth(w.value)} />
        ))}
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip label="↶" title="Undo markup" onClick={p.onUndo} disabled={!p.canUndo} />
        <Chip label="↷" title="Redo markup" onClick={p.onRedo} disabled={!p.canRedo} />
        <Chip label="🗑" title="Delete selected stroke" onClick={p.onDeleteSelected} disabled={!p.hasSelection} />
        <Chip label="⌫" title="Clear all markup" onClick={p.onClear} />
        <span className="mx-0.5 h-4 w-px bg-rl-line" />
        <Chip label="✕" title="Close markup" onClick={p.onClose} />
      </div>
      <div className="truncate px-1 font-mono text-rl-muted">{p.hint}</div>
    </div>
  );
}

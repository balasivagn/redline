import type { ShotGuide } from '../../../core/measure/guides';

/**
 * Render ShotGuide[] as overlay UI: lines/rects in a viewport-sized SVG, labels as HTML pills
 * (crisper text + no font measuring). Pointer-events stay off — chips handle their own clicks.
 */
export function MeasureGuides({ guides, color = 'var(--color-rl-accent)', dimmed = false }: { guides: ShotGuide[]; color?: string; dimmed?: boolean }) {
  const labels = guides.filter((g): g is Extract<ShotGuide, { kind: 'label' }> => g.kind === 'label');
  return (
    <>
      <svg className="pointer-events-none fixed inset-0" width="100%" height="100%" aria-hidden="true" opacity={dimmed ? 0.45 : 1}>
        {guides.map((g, i) => {
          if (g.kind === 'line')
            return <line key={i} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke={color} strokeWidth={1.5} strokeDasharray={dimmed ? '4 3' : undefined} />;
          if (g.kind === 'rect')
            return <rect key={i} x={g.x} y={g.y} width={g.width} height={g.height} fill="rgba(229,72,77,0.06)" stroke={color} strokeWidth={1.5} strokeDasharray={dimmed ? '4 3' : undefined} />;
          return null;
        })}
      </svg>
      {labels.map((g, i) => (
        <div
          key={i}
          className="pointer-events-none fixed -translate-x-1/2 rounded bg-rl-ink/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rl-text shadow"
          style={{ left: g.x, top: g.y - 10, ...(dimmed ? { opacity: 0.55 } : {}) }}
        >
          {g.text}
        </div>
      ))}
    </>
  );
}

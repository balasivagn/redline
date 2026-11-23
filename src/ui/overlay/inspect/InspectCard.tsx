import { useEffect, useMemo, useState, type Ref } from 'react';
import type { FrameworkInfo, SourceLocation } from '../../../core/schema';
import { detectFramework } from '../../../core/capture';
import { fmtPx } from '../../../core/measure/geometry';
import { writeClipboard } from '../../list/copy';
import { useOverlayPanel } from '../layout/OverlayLayout';
import { useViewportTick } from '../hooks';
import { colorIn, nextColorFormat, COLOR_FORMATS, type ColorFormat } from '../../../core/inspect/colors';
import { scanCssVariables, type VarScan } from '../../../core/inspect/variables';
import { scanMatchingRules, sourceLabel, type RuleScan } from '../../../core/inspect/rules';
import { boxModelLine, captureInspect, cssForInspect, dockCornerFor, edgesLine, inspectJson, isTransparentColor, typographyLine } from './inspect';
import { GapBands } from './GapBands';

interface Props {
  /** The picked A element (still connected — the layer unmounts the card otherwise). */
  el: Element;
  /** Bumped by the layer on real layout shifts — re-captures computed values. */
  tick: number;
  /** Pin the inspect measurement (size + box model evidence). */
  onPinInspect: () => void;
  /** Release the pick without pinning. */
  onCancel: () => void;
}

const locText = (l: SourceLocation) => l.file + (l.line ? `:${l.line}` : '');

type Detail = 'tokens' | 'styles';

function Swatch({ color, label, format, onCycle, onCopy }: { color: string; label: string; format: ColorFormat; onCycle: () => void; onCopy: (text: string) => void }) {
  const shown = isTransparentColor(color) ? 'transparent' : colorIn(color, format);
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={`${label}: ${color}`}>
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25"
        style={
          isTransparentColor(color)
            ? // checkerboard so "transparent" reads as a swatch too
              { background: 'repeating-conic-gradient(#6b7280 0% 25%, #d1d5db 0% 50%) 0 0 / 8px 8px' }
            : { background: color }
        }
      />
      <span className="rl-data shrink-0">{label}</span>
      <button
        type="button"
        onClick={onCycle}
        aria-label={`${label} color format ${format} — click to cycle`}
        title={`Cycle format (${COLOR_FORMATS.join(' · ')})`}
        className="rl-control rl-data min-w-0 flex-1 justify-start px-1 text-left [overflow-wrap:anywhere] hover:bg-rl-ink-2"
      >
        {shown}
      </button>
      <button
        type="button"
        onClick={() => onCopy(shown)}
        aria-label={`Copy ${label} color`}
        title="Copy value"
        className="rl-control rl-meta shrink-0 px-1 hover:text-rl-text"
      >
        ⧉
      </button>
    </span>
  );
}

/** One clickable declaration line — copies `prop: value;` (or `--name: authored`). */
function DeclRow({ text, copied, onCopy, dim }: { text: string; copied: boolean; onCopy: () => void; dim?: boolean }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      title="Copy declaration"
      className={`rl-data block w-full rounded px-1 py-0.5 text-left [overflow-wrap:anywhere] hover:bg-rl-ink-2 focus-visible:ring-2 focus-visible:ring-rl-accent focus-visible:outline-none ${dim ? 'text-rl-muted' : ''}`}
    >
      {copied ? 'Copied ✓' : text}
    </button>
  );
}

function SectionToggle({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="rl-control rl-section-label w-full justify-start gap-1 px-1"
    >
      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      {label}
    </button>
  );
}

/** Disclosure line for stylesheets the page won't let us read (cross-origin). */
function SheetAccessNote({ scanned, inaccessible, truncated }: { scanned: number; inaccessible: number; truncated: boolean }) {
  if (inaccessible === 0 && !truncated) return null;
  return (
    <div className="rl-meta px-1 text-rl-warn">
      {inaccessible > 0 ? `${inaccessible} cross-origin stylesheet${inaccessible === 1 ? '' : 's'} couldn't be read` : ''}
      {inaccessible > 0 && truncated ? ' · ' : ''}
      {truncated ? `scan truncated (${scanned} sheets)` : ''}
    </div>
  );
}

/**
 * Docked inspector for the picked A element — a compact corner card so it never sits on top
 * of (or gets mistaken for) the adjacent element the user is about to pick as B.
 * Collapses to a chip; expands to typography, colour swatches (click to cycle hex/rgb/hsl),
 * radius, box model, flex/grid spacing (measured bands drawn on the page), optional
 * framework source context, and on-demand stylesheet scans (custom properties + matching
 * rules) plus copy/pin actions. All values are live computed styles, re-captured when the
 * layer reports a layout shift (`tick`) and on scroll/resize so page-space bands stay glued.
 */
export function InspectCard({ el, tick, onPinInspect, onCancel }: Props) {
  const [expanded, setExpanded] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [framework, setFramework] = useState<FrameworkInfo | null>(null);
  const [colorFormat, setColorFormat] = useState<ColorFormat>('rgb');
  const [details, setDetails] = useState<ReadonlySet<Detail>>(new Set());
  const viewTick = useViewportTick(); // bands/trackers follow scroll + resize

  const data = useMemo(() => {
    if (!el.isConnected) return null;
    try {
      return captureInspect(el);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, tick, viewTick]);

  // Bounded stylesheet scans: run only while the matching section is open (or on export),
  // re-run on real layout shifts (`tick`) so open sections don't go stale — never per
  // frame, never on scroll, and never for a collapsed card.
  const varScan = useMemo<VarScan | null>(() => {
    if (!expanded || !details.has('tokens')) return null;
    try {
      return scanCssVariables(el);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, tick, expanded, details]);

  const ruleScan = useMemo<RuleScan | null>(() => {
    if (!expanded || !details.has('styles')) return null;
    try {
      return scanMatchingRules(el);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, tick, expanded, details]);

  useEffect(() => {
    let alive = true;
    setFramework(null);
    // Existing safe async detection: resolves undefined within ~150 ms when no probe answers.
    detectFramework(el)
      .then((info) => alive && setFramework(info ?? null))
      .catch(() => alive && setFramework(null));
    return () => {
      alive = false;
    };
  }, [el]);

  // Dock once per pick — recomputing on every hover/layout tick would make the card jump.
  const corner = useMemo(() => {
    const r = el.getBoundingClientRect();
    return dockCornerFor(
      { x: r.left, y: r.top, width: r.width, height: r.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
  }, [el]);

  // Registered with the overlay layout packer: the provider keeps this panel clear of the
  // toolbar/drawer and the other workspace panels, and may hand back a tighter bound.
  const panel = useOverlayPanel({ id: 'inspector', corner, width: 320, maxHeight: 560 });
  // The packer owns the ref's element typing; the card root is always a div.
  const panelRef = panel.ref as Ref<HTMLDivElement>;

  const announce = (message: string) => setNote(message);

  const flashCopied = (key: string, message: string) => {
    setCopied(key);
    announce(message);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600);
  };

  const write = async (key: string, text: string, message: string) => {
    try {
      await writeClipboard(text);
      flashCopied(key, message);
    } catch {
      announce('Copy failed — clipboard unavailable');
    }
  };

  const copy = async (kind: 'css' | 'selector' | 'json') => {
    if (!data) return;
    if (kind === 'css') return write('css', cssForInspect(data), 'Computed CSS copied to clipboard');
    if (kind === 'selector') return write('selector', data.selector, 'Selector copied to clipboard');
    // Export scans happen on demand — the card does not keep stylesheet data warm.
    let variables: VarScan | null = varScan;
    let rules: RuleScan | null = ruleScan;
    try {
      variables ??= scanCssVariables(el);
      rules ??= scanMatchingRules(el);
    } catch {
      /* export what we have */
    }
    return write('json', inspectJson(data, { variables, rules }), 'Inspection JSON copied to clipboard');
  };

  const copyText = (key: string, text: string, label: string) => void write(key, text, `Copied ${label}`);

  const toggleDetail = (d: Detail) =>
    setDetails((prev) => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });

  if (!data) return null;
  const size = `${fmtPx(data.rect.width)}×${fmtPx(data.rect.height)}`;
  const layout = data.layout;
  const layoutLine = layout
    ? `${layout.kind}${layout.direction ? ` ${layout.direction}` : ''} · gap ${layout.rowGap}/${layout.columnGap} · ${layout.children} child${layout.children === 1 ? '' : 'ren'}${layout.truncated ? '+' : ''}`
    : null;

  return (
    <>
      {/* Measured inter-child gaps for flex/grid — drawn on the page, not the card. */}
      {expanded && layout && layout.bands.length > 0 && <GapBands bands={layout.bands} />}
      <div
        ref={panelRef}
        role="region"
        aria-label="Inspected element A"
        data-rl-inspector=""
        className="rl-panel pointer-events-auto fixed flex w-[320px] max-w-[calc(100vw-32px)] max-h-[560px] flex-col"
        style={{ maxHeight: 'min(560px, calc(100vh - 32px))', ...(panel.style ?? {}) }}
      >
        {/* Persistent header — doubles as the whole chip when collapsed. The pick summary
            wraps instead of truncating: on the collapsed chip it's the only identifier. */}
        <div data-rl-inspector-header className="flex items-center gap-1 px-2 py-1.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rl-accent text-[10px] font-semibold text-white">A</span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" title={data.selector}>
            A: {data.describe} <span className="rl-data">{size}</span>
          </span>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse inspector' : 'Expand inspector'}
            title={expanded ? 'Collapse' : 'Expand'}
            className="rl-control rl-meta shrink-0 px-1 hover:text-rl-text"
          >
            {expanded ? '▾' : '▸'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Release element A"
            title="Release pick (Esc)"
            className="rl-control rl-meta shrink-0 px-1 hover:text-rl-text"
          >
            ✕
          </button>
        </div>

        {expanded && (
          <>
            {/* Only the detail body scrolls — header and action footer stay put, so the
                pin/copy actions are always reachable however tall the scans grow. */}
            <div data-rl-inspector-body className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain border-t border-rl-line px-2.5 py-2">
            <div className="rl-data break-words" title={`font-family: ${data.fontFamily}`}>
              {typographyLine(data)}
              {data.fontStyle !== 'normal' && data.fontStyle !== '' ? ` · ${data.fontStyle}` : ''}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Swatch color={data.color} label="fg" format={colorFormat} onCycle={() => setColorFormat(nextColorFormat)} onCopy={(t) => copyText('fg', t, 'fg color')} />
              <Swatch color={data.backgroundColor} label="bg" format={colorFormat} onCycle={() => setColorFormat(nextColorFormat)} onCopy={(t) => copyText('bg', t, 'bg color')} />
            </div>
            {data.backdrop && (
              <div className="rl-meta break-words" title={data.backdrop.color}>
                over {data.backdrop.describe} <span className="rl-data">{data.backdrop.color}</span>
              </div>
            )}
            <div className="rl-meta break-words">
              radius <span className="rl-data">{data.borderRadius || '0'}</span>
              {data.borderStyle && data.borderStyle !== 'none' && (
                <>
                  {' · border '}
                  <span className="rl-data">{data.borderWidth} {data.borderStyle}</span>
                </>
              )}
              {' · '}<span className="rl-data">{data.display}</span>
            </div>
            <div className="rl-meta break-words" title={boxModelLine(data.box)}>
              content <span className="rl-data">{fmtPx(data.box.content.width)}×{fmtPx(data.box.content.height)}</span>
              {' · pad '}<span className="rl-data">{edgesLine(data.box.padding)}</span>
              {' · margin '}<span className="rl-data">{edgesLine(data.box.margin)}</span>
            </div>
            {layout && layoutLine && (
              <div className="rl-meta break-words" title={layout.bands.length ? `${layout.bands.length} measured gap band${layout.bands.length === 1 ? '' : 's'} drawn on the page` : undefined}>
                layout <span className="rl-data">{layoutLine}</span>
              </div>
            )}
            {framework?.component && (
              <div className="rl-meta break-words" title={framework.usedAt ? locText(framework.usedAt) : undefined}>
                {'<'}
                {framework.component}
                {'>'}
                {framework.usedAt ? <span className="rl-data"> · {locText(framework.usedAt)}</span> : null}
              </div>
            )}

            <div className="border-t border-rl-line/60 pt-1">
              <SectionToggle label="CSS variables" open={details.has('tokens')} onToggle={() => toggleDetail('tokens')} />
              {details.has('tokens') && (
                <div className="space-y-1 px-0.5 pb-1">
                  <p className="rl-meta px-1">Resolved values come from the browser. Declaration sources are candidates; layers, container conditions and animation can change precedence.</p>
                  {varScan === null && <div className="rl-meta px-1">scanning…</div>}
                  {varScan && varScan.vars.length === 0 && <div className="rl-meta px-1">No custom properties reach this element.</div>}
                  {varScan?.vars.map((v) => (
                    <div key={v.name}>
                      <button
                        type="button"
                        onClick={() => copyText(`var-${v.name}`, `${v.name}: ${v.resolved || 'unset'}`, v.name)}
                        title="Copy resolved value"
                        className="rl-data flex w-full flex-wrap items-baseline gap-x-1.5 rounded px-1 py-0.5 text-left hover:bg-rl-ink-2 focus-visible:ring-2 focus-visible:ring-rl-accent focus-visible:outline-none"
                      >
                        <span className="w-3 shrink-0 text-rl-accent-2">{copied === `var-${v.name}` ? '✓' : ''}</span>
                        <span>{v.name}</span>
                        <span className="min-w-0 [overflow-wrap:anywhere] text-rl-muted">{v.resolved || 'unset'}</span>
                      </button>
                      {v.declarations.map((d, i) => (
                        <div key={i} className="pl-4">
                          <DeclRow
                            text={`${d.status === 'candidate' ? '● ' : d.status === 'invalid' ? '⚠ ' : '○ '}${d.scope}: ${d.authored}${d.important ? ' !important' : ''}  · ${d.on} · ${d.source}`}
                            dim={d.status !== 'candidate'}
                            copied={copied === `decl-${v.name}-${i}`}
                            onCopy={() => copyText(`decl-${v.name}-${i}`, `${d.name}: ${d.authored}${d.important ? ' !important' : ''};`, `${v.name} declaration`)}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                  {varScan && <SheetAccessNote scanned={varScan.scannedSheets} inaccessible={varScan.inaccessibleSheets} truncated={varScan.truncated} />}
                </div>
              )}
            </div>

            <div className="border-t border-rl-line/60 pt-1">
              <SectionToggle label="Matched rules" open={details.has('styles')} onToggle={() => toggleDetail('styles')} />
              {details.has('styles') && (
                <div className="space-y-1 px-0.5 pb-1">
                  {ruleScan === null && <div className="rl-meta px-1">scanning…</div>}
                  {ruleScan && ruleScan.rules.length === 0 && <div className="rl-meta px-1">No author rules match this element.</div>}
                  {ruleScan?.rules.map((r, i) => (
                    <div key={i}>
                      <div className="rl-data break-words px-1 text-rl-muted" title={`${r.conditions.join(' ')} ${r.selector}`.trim()}>
                        {r.conditions.length > 0 ? `${r.conditions.join(' ')} ` : ''}
                        <span className="text-rl-text">{r.selector}</span> · {sourceLabel(r.source)}
                      </div>
                      <div className="pl-3">
                        {r.declarations.map((d, j) => (
                          <DeclRow
                            key={j}
                            text={`${d.property}: ${d.value}${d.important ? ' !important' : ''};`}
                            copied={copied === `rule-${i}-${j}`}
                            onCopy={() => copyText(`rule-${i}-${j}`, `${d.property}: ${d.value}${d.important ? ' !important' : ''};`, 'declaration')}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                  {ruleScan && <SheetAccessNote scanned={ruleScan.scannedSheets} inaccessible={ruleScan.inaccessibleSheets} truncated={ruleScan.truncated} />}
                </div>
              )}
            </div>
            </div>

            {/* Persistent action footer — never inside the scroll region, so pin/copy stay
                reachable at any content height or viewport constraint. */}
            <div data-rl-inspector-actions className="flex shrink-0 flex-wrap items-center gap-1 border-t border-rl-line px-2 py-1.5">
              <button
                type="button"
                onClick={onPinInspect}
                className="rl-control bg-rl-accent font-medium text-white hover:bg-rl-accent-2"
              >
                Pin inspect
              </button>
              <button
                type="button"
                onClick={() => void copy('css')}
                className="rl-control"
              >
                {copied === 'css' ? 'Copied ✓' : 'Copy CSS'}
              </button>
              <button
                type="button"
                onClick={() => void copy('selector')}
                className="rl-control"
              >
                {copied === 'selector' ? 'Copied ✓' : 'Copy selector'}
              </button>
              <button
                type="button"
                onClick={() => void copy('json')}
                className="rl-control"
              >
                {copied === 'json' ? 'Copied ✓' : 'Copy JSON'}
              </button>
              <div className="rl-meta basis-full pt-0.5">click another element to measure A→B</div>
            </div>
          </>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {note}
        </div>
      </div>
    </>
  );
}

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { buildAnchor, type ResolvedAnchor } from '../../core/anchor';
import { captureDom, capturePage, detectFramework } from '../../core/capture';
import { onRedlineEvent, rpc } from '../../core/rpc';
import { newId, type Annotation, type PageInfo, type Rect } from '../../core/schema';
import type { Measurement } from '../../core/measure/schema';
import { measurementBounds, pageToViewport, unionRect } from '../../core/measure/geometry';
import { guidesForMeasurement } from '../../core/measure/guides';
import { pageKeyFor } from '../../core/page-key';
import { buildAnnotation, captureShot, withEditedText, withNewAnchor, withTimeout } from './annotation';
import { MeasureLayer } from './measure/MeasureLayer';
import { MeasurePins, mergeMeasurements } from './measure/MeasurePins';
import { captureMeasureShot, shotResultFields, useMeasurements } from './measure/useMeasurements';
import { targetsMatchSnapshot } from '../../core/measure/capture';
import { CommentBox } from './CommentBox';
import { HostContext, eventInHost } from './context';
import { Drawer } from './Drawer';
import { AlignmentGuides } from './guides';
import { guidesPersistence } from './guidesPersistence';
import { MarkupRoot } from './markup/MarkupRoot';
import { toRect } from './geometry';
import { usePageKey, usePins, useSettings } from './hooks';
import { OverlayLayoutProvider } from './layout/OverlayLayout';
import { Pill, DRAWER_WIDTH } from './Pill';
import { PinsLayer } from './Pins';
import { PickLayer, type Pick } from './PickLayer';
import { resolveShortcut, deepTarget, isEditableTarget } from './shortcuts';
import { initialState, isIntercepting, reducer } from './state';
import { Toasts, type Toast } from './Toasts';
import type { Draft, SaveRequest } from './types';

interface Props {
  /** Our shadow host element. */
  host: HTMLElement;
  /** Unmount the UI (✕). */
  onClose: () => void;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function pinRect(r: ResolvedAnchor | undefined): Rect {
  if (!r) return { x: 0, y: 0, width: 0, height: 0 };
  return r.clientRect ?? { x: r.clientPoint.x - 11, y: r.clientPoint.y - 11, width: 22, height: 22 };
}

export function Overlay({ host, onClose }: Props) {
  const [settings, updateSettings] = useSettings();
  const pageKey = usePageKey();
  const [state, dispatch] = useReducer(reducer, initialState);
  const pins = usePins(pageKey, host, state.visible);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftKey, setDraftKey] = useState(0);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Measurements: pins on the page (persisted per page), plus the list staged onto the draft.
  // Staged ids stay in the standalone store until a save succeeds — staging only hides them
  // from the attach list; a cancel/nav/reload can never lose them.
  const measurements = useMeasurements(pageKey);
  const [draftMeasurements, setDraftMeasurements] = useState<Measurement[]>([]);
  /** True while measuring from inside the comment box (mode stays 'editing'). */
  const [measuring, setMeasuring] = useState(false);
  const [workspaceTool, setWorkspaceTool] = useState<'guides' | 'markup' | null>(null);
  /** MeasureLayer registers its pending-cancel here (Esc in measure mode hits it first). */
  const measureEscRef = useRef<(() => boolean) | null>(null);
  const measuringRef = useRef(measuring);
  measuringRef.current = measuring;
  const draftMeasurementsRef = useRef(draftMeasurements);
  draftMeasurementsRef.current = draftMeasurements;
  /** In-flight measurement screenshot captures, by measurement id. */
  const pendingShotsRef = useRef(new Map<string, Promise<void>>());
  /** Latest shot result per measurement id — survives store moves (session↔draft) and state lag. */
  const lastShotRef = useRef(new Map<string, ReturnType<typeof shotResultFields>>());

  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const measurementsRef = useRef(measurements);
  measurementsRef.current = measurements;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** Page identity stamped when the draft was created — a mid-save navigation can't retarget it. */
  const draftOriginRef = useRef<PageInfo | null>(null);
  const toastId = useRef(0);

  const pushToast = useCallback((text: string, action?: Toast['action'], ms = 4000) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, action }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  // Background events: show/hide, open.
  useEffect(
    () =>
      onRedlineEvent((e) => {
        if (e.type === 'ui/toggle') dispatch({ type: 'toggleVisible' });
        else if (e.type === 'ui/open') dispatch({ type: 'open' });
      }),
    [],
  );

  // SPA route change: drop transient state. The measurement store follows the new page key
  // itself — this is an in-memory reset, NOT a delete of the old page's persisted pins.
  const lastKey = useRef(pageKey);
  useEffect(() => {
    if (lastKey.current !== pageKey) {
      lastKey.current = pageKey;
      setDraft(null);
      setDraftMeasurements([]);
      setMeasuring(false);
      draftOriginRef.current = null;
      dispatch({ type: 'routeChanged' });
    }
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep draft and mode consistent.
  useEffect(() => {
    if (state.mode !== 'editing' && draft) {
      setDraft(null);
      setMeasuring(false);
      // Nothing to restore: staged measurements stayed durable in the standalone store.
      setDraftMeasurements([]);
    } else if (state.mode === 'editing' && !draft) dispatch({ type: 'endEdit' });
  }, [state.mode, draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if (!s.visible) return;
      const path = e.composedPath?.() ?? [];
      const inCommentBox = path.some((n) => n instanceof Element && n.hasAttribute('data-rl-comment'));
      // ⌘/Ctrl+Z undoes the last measurement pin add/remove — but never while typing or editing
      // a comment (the field's own undo wins there), and never while the guides or markup
      // panels are active: they mark the host and own undo exclusively.
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        if (
          !host.hasAttribute('data-rl-guides-active') &&
          !host.hasAttribute('data-rl-markup-active') &&
          s.mode !== 'editing' &&
          !inCommentBox &&
          !isEditableTarget(deepTarget(e)) &&
          measurementsRef.current.undo()
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      const act = resolveShortcut(e, settingsRef.current.shortcuts, { mode: s.mode, inCommentBox });
      if (!act || act === 'dictate') return; // dictate is handled by the comment box itself
      if (act === 'escape') {
        // An open measurement card marks the host — its own Esc handling (close the card)
        // must win over everything below.
        if (host.hasAttribute('data-rl-measure-card-open')) return;
        // While the guides panel is enabled it marks the host and owns Esc: its handler
        // deselects first, then closes the panel; the mode/editor escape runs only after that.
        if (host.hasAttribute('data-rl-guides-active')) return;
        // Same arbitration for the markup panel: it cancels an in-progress stroke/region or
        // closes itself; mode escape runs only once it's closed.
        if (host.hasAttribute('data-rl-markup-active')) return;
        if (measuringRef.current) {
          // Inside the comment-box measure flow: cancel a pending pick first, else back to the box.
          // stopImmediatePropagation: the box's own Esc handler must not cancel the finding.
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!measureEscRef.current?.()) setMeasuring(false);
          return;
        }
        if (s.mode === 'collapsed' || s.mode === 'editing') return;
        if (s.mode === 'measure' && measureEscRef.current?.()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (isEditableTarget(deepTarget(e)) && eventInHost(e, host)) return; // inline editors handle their own Esc
        e.preventDefault();
        if (s.mode !== 'toolbar' || s.drawerOpen) e.stopPropagation();
        dispatch({ type: 'escape' });
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (act === 'pin' || act === 'area' || act === 'measure') dispatch({ type: 'setMode', mode: act });
      else if (act === 'list') dispatch({ type: 'toggleDrawer' });
      else if (act === 'screenshot') void updateSettings({ screenshotByDefault: !settingsRef.current.screenshotByDefault });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [host, updateSettings]);

  const openEdit = useCallback((a: Annotation) => {
    setDraft({ kind: 'existing', annotation: a, getRect: () => pinRect(pinsRef.current.resolved.get(a.id)) });
    draftOriginRef.current = a.page;
    setDraftMeasurements(a.measurements ?? []);
    measurements.remember((a.measurements ?? []).map((x) => x.id)); // keep their M-labels
    setDraftKey((k) => k + 1);
    dispatch({ type: 'beginEdit', id: a.id });
  }, [measurements]);

  const onPick = useCallback(
    async (pick: Pick) => {
      const s = stateRef.current;
      try {
        if (s.mode === 'repin') {
          if (pick.kind !== 'pin') return;
          const prev = pinsRef.current.annotations.find((a) => a.id === s.repinId);
          if (!prev) {
            dispatch({ type: 'endRepin' });
            return;
          }
          const el = pick.element;
          const { anchor, element } =
            prev.anchor.kind === 'area'
              ? buildAnchor({ kind: 'area', clientRect: toRect(el.getBoundingClientRect()) })
              : buildAnchor({ kind: 'pin', element: el, clientPoint: pick.point });
          const framework = await detectFramework(element).catch(() => undefined);
          const next = withNewAnchor(prev, { anchor, dom: captureDom(element), framework, page: capturePage() });
          await rpc('ann/save', { annotation: next });
          dispatch({ type: 'endRepin' });
          void pinsRef.current.reload();
          pushToast(`Re-pinned #${prev.number}`);
        } else if (pick.kind === 'pin' && s.mode === 'pin') {
          const { anchor, element } = buildAnchor({ kind: 'pin', element: pick.element, clientPoint: pick.point });
          draftOriginRef.current = capturePage();
          setDraftMeasurements([]);
          setDraft({
            kind: 'new',
            anchorKind: 'pin',
            anchor,
            element,
            dom: captureDom(element),
            framework: detectFramework(element).catch(() => undefined),
            getRect: () => toRect(element.getBoundingClientRect()),
          });
          setDraftKey((k) => k + 1);
          dispatch({ type: 'beginNew' });
        } else if (pick.kind === 'area' && s.mode === 'area') {
          const { anchor, element } = buildAnchor({ kind: 'area', clientRect: pick.rect });
          draftOriginRef.current = capturePage();
          setDraftMeasurements([]);
          const sx = window.scrollX;
          const sy = window.scrollY;
          const r0 = pick.rect;
          setDraft({
            kind: 'new',
            anchorKind: 'area',
            anchor,
            element,
            dom: captureDom(element),
            framework: detectFramework(element).catch(() => undefined),
            getRect: () => ({ ...r0, x: r0.x - (window.scrollX - sx), y: r0.y - (window.scrollY - sy) }),
          });
          setDraftKey((k) => k + 1);
          dispatch({ type: 'beginNew' });
        }
      } catch (err) {
        pushToast(`Couldn't select that: ${msg(err)}`);
      }
    },
    [pushToast],
  );

  /** A completed measurement: pinned to the page, or straight onto the open draft. */
  const onPinMeasure = useCallback(
    (m: Measurement) => {
      // Always durable as a standalone pin FIRST — an in-box measurement survives
      // cancel/SPA nav/reload exactly like a toolbar pin. Staging only marks it attached.
      measurements.add(m);
      if (measuringRef.current) {
        setDraftMeasurements((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]));
        // Back to the intact editor (the box stayed mounted, just suspended, while measuring).
        setMeasuring(false);
      }
      // Annotated shot evidence when screenshots are on; best-effort, flags failures on the pin.
      if (settingsRef.current.screenshotByDefault) {
        const p = captureMeasureShot(host, m)
          .then((next) => {
            // Route by ownership, not UI mode: the id may have moved session↔draft (or be
            // about to be saved) while the capture was in flight. Merge only capture-result
            // fields so a desired value typed mid-capture is never clobbered.
            const fields = shotResultFields(next);
            lastShotRef.current.set(m.id, fields);
            measurements.update(m.id, fields);
            setDraftMeasurements((ms) => ms.map((x) => (x.id === m.id ? ({ ...x, ...fields } as Measurement) : x)));
          })
          .catch(() => {});
        pendingShotsRef.current.set(m.id, p);
        void p.finally(() => {
          if (pendingShotsRef.current.get(m.id) === p) pendingShotsRef.current.delete(m.id);
        });
      }
    },
    [host, measurements],
  );

  /** A user-requested (re)capture: tracked in pendingShots so an immediate Save waits for the
   *  retake before enriching, and merged by id into whichever store owns it right now. */
  const retakeMeasureShot = useCallback(
    (m: Measurement) => {
      const p = captureMeasureShot(host, m)
        .then((next) => {
          const fields = shotResultFields(next);
          lastShotRef.current.set(m.id, fields);
          // Ownership may have changed while the capture was in flight — patch both stores.
          measurementsRef.current.update(m.id, fields);
          setDraftMeasurements((ms) => ms.map((x) => (x.id === m.id ? ({ ...x, ...fields } as Measurement) : x)));
        })
        .catch(() => {});
      pendingShotsRef.current.set(m.id, p);
      void p.finally(() => {
        if (pendingShotsRef.current.get(m.id) === p) pendingShotsRef.current.delete(m.id);
      });
    },
    [host],
  );

  const attachMeasurement = useCallback((m: Measurement) => {
    // The standalone record stays durable: staging only hides it from the attach list.
    // The transfer happens in save(), after the annotation write lands — a cancel, failed
    // save, navigation or reload can never lose the pin.
    setDraftMeasurements((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]));
  }, []);

  const detachMeasurement = useCallback(
    (id: string) => {
      const m = draftMeasurementsRef.current.find((x) => x.id === id);
      setDraftMeasurements((ms) => ms.filter((x) => x.id !== id));
      // Back to the page as a session pin (add is idempotent); its M-label is retained. When a
      // durable standalone copy already exists — it was only hidden while staged — merge the
      // draft's edits onto it so a desired value typed while attached isn't lost on detach.
      if (m) {
        measurements.update(m.id, m);
        measurements.add(m);
      }
    },
    [measurements],
  );

  const patchDraftMeasurement = useCallback(
    (id: string, patch: Partial<Measurement>) => {
      setDraftMeasurements((ms) => ms.map((x) => (x.id === id ? ({ ...x, ...patch } as Measurement) : x)));
      // A staged pin still owns its durable standalone record — keep it in sync so a reload
      // mid-edit can't revert a desired value the user just typed.
      measurements.update(id, patch);
    },
    [measurements],
  );

  const save = useCallback(
    async (req: SaveRequest) => {
      const d = draftRef.current;
      if (!d) return;
      // Freeze everything the save needs: an SPA navigation or a screenshot await must not
      // retarget the comment to the new route, close a newer route's draft, or attach that
      // route's measurements to this one.
      const frozenPage = draftOriginRef.current ?? capturePage();
      const frozenKey = pageKeyFor(frozenPage.url);
      const stagedAtSave = draftMeasurementsRef.current;
      const pendingAtSave = [...pendingShotsRef.current.values()];
      // Merge shot fields that have already landed — covers results queued behind a state flush.
      const merged = stagedAtSave.map((m) => {
        const latest = lastShotRef.current.get(m.id);
        return latest ? ({ ...m, ...latest } as Measurement) : m;
      });
      // Targets that moved/changed since the measurement was pinned: keep the frozen numbers
      // (immutable evidence). The "guides omitted" flag is only stamped when this save will
      // actually take a fresh screenshot — editing text or saving without a shot leaves the
      // measurement's prior note untouched.
      const takingShot = d.kind === 'new' && req.withShot;
      const staleIds = takingShot ? new Set(merged.filter((m) => m.source === 'dom' && !targetsMatchSnapshot(m)).map((m) => m.id)) : new Set<string>();
      const attached = staleIds.size
        ? merged.map((m) => (staleIds.has(m.id) ? { ...m, note: 'targets moved/changed since measurement — screenshot guides omitted' } : m))
        : merged;

      // TEXT FIRST: the write is dispatched before ANY await — no framework probe, pending
      // measurement shot, or screenshot sits between Save and durability, so a hard navigation
      // right after Save can't lose the comment. For an existing comment that's ann/edit:
      // merged atomically onto the LATEST stored record, so evidence landed by a late
      // enrichment (screenshot, framework, measurement shots) survives instead of being
      // replaced by the draft's stale copy.
      const saved = await withTimeout(
        d.kind === 'existing'
          ? rpc('ann/edit', {
              pageKey: frozenKey,
              id: d.annotation.id,
              comment: withEditedText(d.annotation, req.text, req.dictated).comment,
              measurements: attached,
            })
          : rpc('ann/save', {
              annotation: buildAnnotation({
                id: newId(),
                now: new Date().toISOString(),
                pageKey: frozenKey,
                page: frozenPage,
                anchor: d.anchor,
                dom: d.dom,
                text: req.text,
                source: req.source,
                measurements: attached.length ? attached : undefined,
              }),
            }),
        10_000,
        'Saving took too long. Try again.',
      );
      if (!saved) throw new Error('the comment was deleted while you were editing');

      // Ownership transfer — only now that the annotation is durable. Staged evidence still
      // lives under the ORIGIN page's standalone record: remove it there (a store-side
      // read-filter-write, so a navigation mid-save still cleans the right page) and release
      // it from the live list when we're still on that page. Both are best-effort: a leftover
      // pin duplicates evidence, it never loses it.
      const transferredIds = attached.map((m) => m.id);
      if (transferredIds.length) {
        void rpc('measure/remove', { pageKey: frozenKey, ids: transferredIds }).catch(() => {});
        if (pageKeyFor(location.href) === frozenKey) measurementsRef.current.release(transferredIds);
      }

      // Only tear down if the same draft is still open — a route change may already have dropped
      // it, and a newer draft must never be cleared by an older save completing late.
      if (draftRef.current === d) {
        draftOriginRef.current = null;
        setDraftMeasurements([]);
        setDraft(null);
        dispatch({ type: 'endEdit' });
      }
      void pinsRef.current.reload();

      // Enrichment — detached and best-effort. The framework probe, the annotated screenshot and
      // measurement shots that were still in flight land on the saved annotation via a second,
      // conditional save. The route guard keeps B-route pixels off an A-route comment, and the
      // atomic updatedAt guard keeps it from overwriting a later edit or resurrecting a deleted
      // comment; a hard navigation simply kills it — the text is already durable.
      void (async () => {
        try {
          const sameRoute = () => pageKeyFor(location.href) === frozenKey;
          if (pendingAtSave.length) await Promise.allSettled(pendingAtSave);
          const framework = d.kind === 'new' ? await d.framework.catch(() => undefined) : undefined;
          let screenshot;
          if (d.kind === 'new' && req.withShot && sameRoute()) {
            try {
              // Cover the target plus every *coherent* attached measurement's geometry.
              const scroll = { x: window.scrollX, y: window.scrollY };
              const drawable = attached.filter((m) => !staleIds.has(m.id));
              const rect = drawable.length
                ? unionRect([d.getRect(), ...drawable.flatMap((m) => measurementBounds(m).map((r) => pageToViewport(r, scroll)))])
                : d.getRect();
              const guides = drawable.length ? drawable.flatMap((m) => guidesForMeasurement(m, scroll)) : undefined;
              const view = { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 };
              screenshot = await captureShot(host, rect, undefined, guides);
              if (screenshot && !sameRoute()) {
                screenshot = undefined; // navigated mid-capture — these pixels belong to another page
              }
              // Coherence: the capture must see the same view the guides/crop were computed for.
              const viewMoved =
                Math.abs(window.scrollX - scroll.x) > 0.5 ||
                Math.abs(window.scrollY - scroll.y) > 0.5 ||
                window.innerWidth !== view.w ||
                window.innerHeight !== view.h ||
                (window.devicePixelRatio || 1) !== view.dpr;
              if (screenshot && viewMoved && sameRoute()) {
                const scroll2 = { x: window.scrollX, y: window.scrollY };
                const rect2 = drawable.length
                  ? unionRect([d.getRect(), ...drawable.flatMap((m) => measurementBounds(m).map((r) => pageToViewport(r, scroll2)))])
                  : d.getRect();
                const guides2 = drawable.length ? drawable.flatMap((m) => guidesForMeasurement(m, scroll2)) : undefined;
                screenshot = await captureShot(host, rect2, undefined, guides2);
              }
              if (screenshot && !sameRoute()) screenshot = undefined; // route changed mid-retry — discard
              if (!screenshot && sameRoute()) pushToast('Saved without a screenshot (target is off-screen)');
              if (staleIds.size) pushToast(`${staleIds.size} measurement(s) changed since capture — saved as numbers only`);
            } catch (err) {
              pushToast(`Saved without a screenshot: ${msg(err)}`);
            }
          }
          // Measurement shot results that landed after the first save merge back onto the staged evidence.
          const enrichedMeasurements = attached.some((m) => {
            const latest = lastShotRef.current.get(m.id);
            return latest && (latest.shot !== m.shot || latest.note !== m.note);
          })
            ? attached.map((m) => {
                const latest = lastShotRef.current.get(m.id);
                return latest ? ({ ...m, ...latest } as Measurement) : m;
              })
            : undefined;
          if (!framework && !screenshot && !enrichedMeasurements) return;
          // Build the enriched copy off the stored record, then write it back atomically behind
          // the updatedAt guard — a re-edit or delete between the list and the enrich makes it a
          // no-op (the check and write share one repo queue slot, so this is not a TOCTOU).
          const stored = (await rpc('ann/list', { pageKey: frozenKey })).find((a) => a.id === saved.id);
          if (!stored || stored.updatedAt !== saved.updatedAt) return;
          const enriched: Annotation = { ...stored, updatedAt: new Date().toISOString() };
          if (framework && !stored.dom.framework) enriched.dom = { ...stored.dom, framework };
          if (screenshot) enriched.screenshot = screenshot;
          if (enrichedMeasurements && stored.measurements) {
            const byId = new Map(enrichedMeasurements.map((m) => [m.id, m]));
            enriched.measurements = stored.measurements.map((m) => byId.get(m.id) ?? m);
          }
          const applied = await rpc('ann/enrich', { annotation: enriched, expectUpdatedAt: saved.updatedAt }).catch(() => null);
          if (applied) void pinsRef.current.reload();
        } catch {
          /* enrichment is best-effort — the comment is already saved */
        }
      })();
    },
    [host, pushToast],
  );

  const cancelEdit = useCallback(() => {
    setMeasuring(false);
    // Nothing to restore: staged measurements stayed in the durable standalone store the
    // whole time — attach only hid them and in-box pins were added at pin time.
    draftOriginRef.current = null;
    setDraftMeasurements([]);
    setDraft(null);
    dispatch({ type: 'endEdit' });
  }, []);

  const remove = useCallback(
    async (a: Annotation) => {
      try {
        const { deleted } = await rpc('ann/delete', { ids: [a.id] });
        void pinsRef.current.reload();
        pushToast(
          'Deleted ·',
          {
            label: 'Undo',
            run: () => {
              rpc('ann/restore', { annotations: deleted })
                .then(() => pinsRef.current.reload())
                .catch((err) => pushToast(`Couldn't undo: ${msg(err)}`));
            },
          },
          5000,
        );
      } catch (err) {
        pushToast(`Couldn't delete: ${msg(err)}`);
      }
    },
    [pushToast],
  );

  const focusPin = useCallback((a: Annotation) => {
    const r = pinsRef.current.resolved.get(a.id);
    if (r?.status === 'attached') {
      r.element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    } else {
      window.scrollTo({ top: Math.max(0, a.anchor.pagePoint.y - window.innerHeight / 2), behavior: 'smooth' });
    }
    setFlashId(a.id);
    window.setTimeout(() => setFlashId((cur) => (cur === a.id ? null : cur)), 1600);
  }, []);

  const openSettings = useCallback(
    (section?: 'voice' | 'shortcuts' | 'general') => {
      rpc('open/settings', section ? { section } : {}).catch((err) => pushToast(`Couldn't open settings: ${msg(err)}`));
    },
    [pushToast],
  );

  const closeAll = useCallback(() => {
    rpc('site/setEnabled', { origin: location.origin, enabled: false }).catch(() => {});
    onClose();
  }, [onClose]);

  if (!state.visible) return null;

  const nextNumber = pins.annotations.reduce((m, a) => Math.max(m, a.number), 0) + 1;
  const editingId = draft?.kind === 'existing' ? draft.annotation.id : null;

  // Evidence on the page = session pins ∪ measurements staged on the open draft — results
  // measured from inside the comment box show immediately, and an opened finding's saved
  // measurements are visible while it's being edited. Updates/removals route by ownership.
  const draftIds = new Set(draftMeasurements.map((m) => m.id));
  const visibleMeasurements = mergeMeasurements(measurements.list, draftMeasurements);

  return (
    <HostContext.Provider value={host}>
      <OverlayLayoutProvider drawerWidth={state.drawerOpen ? DRAWER_WIDTH : 0}>
      <PinsLayer
        annotations={pins.annotations}
        resolved={pins.resolved}
        flashId={flashId}
        hideId={state.mode === 'editing' ? editingId : null}
        onEdit={openEdit}
        onDelete={remove}
      />
      {isIntercepting(state.mode) && state.mode !== 'measure' && !measuring && (
        <PickLayer mode={state.mode as 'pin' | 'area' | 'repin' | 'editing'} onPick={onPick} />
      )}
      {(state.mode === 'measure' || measuring) && (
        <MeasureLayer
          onPin={onPinMeasure}
          registerEscape={(fn) => {
            measureEscRef.current = fn;
          }}
          barCorner={settings.pillCorner.endsWith('r') ? 'tl' : 'tr'}
        />
      )}
      {visibleMeasurements.length > 0 && (
        <MeasurePins
          measurements={visibleMeasurements}
          indexOf={measurements.indexOf}
          onUpdate={(id, patch) => (draftIds.has(id) ? patchDraftMeasurement(id, patch) : measurements.update(id, patch))}
          onRemove={(id) => {
            if (draftIds.has(id)) detachMeasurement(id);
            else {
              const gone = measurements.list.find((x) => x.id === id);
              measurements.remove(id);
              // Restore THIS pin — a stack undo could pop a newer, unrelated action instead.
              if (gone) pushToast('Measurement deleted', { label: 'Undo', run: () => measurementsRef.current.add(gone) }, 5000);
            }
          }}
          onShot={retakeMeasureShot}
        />
      )}
      <AlignmentGuides pageKey={pageKey} host={host} persistence={guidesPersistence}
        pillCorner={settings.pillCorner}
        suppressed={isIntercepting(state.mode) || measuring || workspaceTool === 'markup'}
        onArmTool={() => {
          setWorkspaceTool('guides');
          const m = stateRef.current.mode;
          if (m === 'pin' || m === 'area' || m === 'measure' || m === 'repin') dispatch({ type: 'escape' });
        }} />
      <MarkupRoot
        host={host}
        pageKey={pageKey}
        suppressed={isIntercepting(state.mode) || measuring || workspaceTool === 'guides'}
        pillCorner={settings.pillCorner}
        onArmTool={() => {
          setWorkspaceTool('markup');
          // Leave a pointer-owning mode so markup can take the surface — but never close a
          // comment draft: 'editing' and the in-box measure flow keep markup suppressed.
          const m = stateRef.current.mode;
          if (m === 'pin' || m === 'area' || m === 'measure' || m === 'repin') dispatch({ type: 'escape' });
        }}
      />
      <Drawer
        open={state.drawerOpen}
        pageKey={pageKey}
        count={pins.annotations.length}
        detachedIds={pins.detachedIds}
        onClose={() => dispatch({ type: 'closeDrawer' })}
        onFocus={focusPin}
        onRepin={(a) => dispatch({ type: 'beginRepin', id: a.id })}
        onEditInPage={openEdit}
      />
      {state.mode === 'editing' && draft && (
        <div data-rl-comment="">
          <CommentBox
            key={draftKey}
            draft={draft}
            nextNumber={nextNumber}
            settings={settings}
            suspended={measuring}
            onCancel={cancelEdit}
            onSave={save}
            onOpenVoiceSettings={() => openSettings('voice')}
            onUseChromeSpeech={() => updateSettings({ voice: { ...settings.voice, engine: 'chrome' } })}
            measurements={{
              attached: draftMeasurements,
              // Staged pins are hidden here — they're already attached to this draft.
              session: measurements.list.filter((m) => !draftIds.has(m.id)),
              indexOf: measurements.indexOf,
              onAttach: attachMeasurement,
              onDetach: detachMeasurement,
              onMeasure: () => setMeasuring(true),
              onPatch: patchDraftMeasurement,
              onShot: retakeMeasureShot,
            }}
          />
        </div>
      )}
      <Pill
        mode={state.mode}
        resume={state.resume}
        drawerOpen={state.drawerOpen}
        count={pins.annotations.length}
        settings={settings}
        onExpand={() => dispatch({ type: 'expand' })}
        onCollapse={() => dispatch({ type: 'collapse' })}
        onSetMode={(m) => dispatch({ type: 'setMode', mode: m })}
        onToggleShot={() => void updateSettings({ screenshotByDefault: !settings.screenshotByDefault })}
        onToggleList={() => dispatch({ type: 'toggleDrawer' })}
        onSettings={() => openSettings()}
        onClose={closeAll}
        onMoveCorner={(pillCorner) => void updateSettings({ pillCorner })}
      />
      {state.mode === 'repin' && (
        <div className="pointer-events-none fixed top-3 left-1/2 -translate-x-1/2 rounded-md bg-rl-accent px-3 py-1 text-xs font-medium text-white shadow-lg">
          Click an element to re-pin · Esc to cancel
        </div>
      )}
      <Toasts toasts={toasts} dismiss={dismissToast} />
      </OverlayLayoutProvider>
    </HostContext.Provider>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LineSwatchView } from '../line-swatch';
import { Button } from 'ui';
import type { TargetPrint } from 'lib/pattern-import/pieces/ink-contour/target-print';
import type { PieceCandidate, PieceEdit, PtMm } from 'lib/pattern-import/types';
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';
import { sameReviewOutline } from 'lib/pattern-import/pieces/ink-contour/source-span';
import type { CornerSelection, CornerPreview } from 'lib/pattern-import/pieces/ink-contour/corner';
import {
  deformCornerPath,
  type ElasticGesture,
} from 'lib/pattern-import/pieces/ink-contour/elastic-path';
import { fingerprint } from 'lib/pattern-import/fabrics/draft';
import {
  acceptOutlineEdit,
  whyNotAcceptable,
  withOutlineAcceptance,
} from 'lib/pattern-import/pieces/accept-outline';
import type { Fault } from 'lib/pattern-import/pieces/guard/geometry';
import type { GuardVerdict } from 'lib/pattern-import/pieces/guard';
import { absentActions } from 'lib/pattern-import/pieces/absent-size';
import type { CornerDraft, ImportSessionApi } from '../use-import-session';
import { OutlineCanvas, outlineSizeLayers } from './outline-canvas';
import { guardLabels, notOfferedWords, outlineLocations } from './outline-reasons';
import { SAVE_WORDS, useSaving } from './use-saving';

type Props = {
  api: ImportSessionApi;
  candidate: PieceCandidate;
  initialIssue?: number;
  relatedIssues?: number[];
  onLeave?: () => void;
  /**
   * 5a place window: edit the outline as written at this point (a gate place, a doubtful spot),
   * not at a guard fault. The tools only run when the operator picks one; the edit is saved as
   * `baseKind: 'place'`.
   */
  place?: PtMm;
  /** The place window's picture across, mm (36 unless the place lies in a gap of the print). */
  placeWidthMm?: number;
  displaySize?: string;
  /** Where the edits go (the place window: `api.editPlace`); default: the piece edits. */
  commit?: (edits: PieceEdit[]) => void;
  /** The place window's right column: the tools and their status are rendered there. */
  actionsSlot?: HTMLElement | null;
  /**
   * Inside the place window (5a): its column says «keep it» and its legend names the lines, so the
   * editor drops its own «Accept current outline» and its own legend (b9, 6 Dec: 2, B).
   */
  windowed?: boolean;
  /** Another tool of the window is open: this editor's tool buttons step aside (b9 A). */
  toolsHidden?: boolean;
  /** Tells the window a tool of this editor is open. */
  onTool?: (on: boolean) => void;
  /**
   * b9, 7 Dec (A2): on the pieces step the window puts «use the suggested line» beside its own
   * «keep the outline now», outside the tools — the editor renders that button into this slot.
   */
  primarySlot?: HTMLElement | null;
  /** The window's place for what was saved or refused (mockup: above the answers, not in the
   *  folded tools). */
  statusSlot?: HTMLElement | null;
  /** Tells the window whether a blue proposal is drawn and whether it can be saved (A2). */
  onProposal?: (shown: boolean, ok: boolean) => void;
  /**
   * The simplified window (place-window-simple-mockup.html, owner OK 8 Dec): «Neither — draw it
   * myself» is the window's link; drawing is the route through points, opened and closed by it.
   */
  drawing?: boolean;
  onDrawing?: (on: boolean) => void;
  /** The window's legend, on the picture's foot line. */
  legend?: React.ReactNode;
};

type Proposal = {
  selection: CornerSelection;
  result: CornerPreview;
};

export function CornerReview(props: Props) {
  const { api, candidate: c, initialIssue = 0, relatedIssues } = props;
  const signature = useMemo(
    () => fingerprint(JSON.stringify([c.operatorSection ?? c.cornerBase, c.outer, c.guard])),
    [c],
  );
  const keyFor = (index: number) => [c.seed, c.rank, index, signature].join('/');
  const keys = props.place
    ? [
        [
          c.seed,
          c.rank,
          'place',
          props.place.x.toFixed(1),
          props.place.y.toFixed(1),
          signature,
        ].join('/'),
      ]
    : [initialIssue, ...(relatedIssues ?? [])].map(keyFor);
  // A location can include a second finding with a draft from an earlier review.
  const draftKey = keys.find((key) => api.inputs.cornerDrafts?.[key]) ?? keys[0];
  return <CornerEditor key={draftKey} {...props} draftKey={draftKey} />;
}

function WarningList({ issues, title }: { issues: Fault[]; title: string }) {
  if (!issues.length) return null;
  return (
    <div>
      {title} ({issues.length}):
      <ol className='list-decimal pl-5'>
        {issues.map((issue, i) => (
          <li key={i}>{guardLabels[issue.kind]}</li>
        ))}
      </ol>
    </div>
  );
}

function CornerEditor({
  api,
  candidate: c,
  initialIssue = 0,
  onLeave,
  draftKey,
  place,
  placeWidthMm,
  displaySize,
  commit,
  actionsSlot,
  windowed,
  toolsHidden,
  onTool,
  primarySlot,
  statusSlot,
  onProposal,
  drawing,
  onDrawing,
  legend,
}: Props & { draftKey: string }) {
  // 6f, 8 Dec: no save while the files are written again after the last one (a second save in
  // that run went out as an ordinary piece edit and dropped the draft off the check step)
  const held = !!api.session.busy || !!api.writeStorage?.rewriting;
  const saved = api.inputs.cornerDrafts?.[draftKey];
  const sizeLayers = useMemo(
    () => outlineSizeLayers(api.session, c.seed, c.rank, !!place),
    [api.session, c.seed, c.rank, place],
  );
  const [target, setTarget] = useState<TargetPrint>();
  const lookup = api.lookupTargetPrint,
    targetX = place?.x,
    targetY = place?.y;
  useEffect(() => {
    let active = true;
    setTarget(undefined);
    if (!sizeLayers && targetX != null && targetY != null && lookup) {
      lookup({ rank: c.rank, at: { x: targetX, y: targetY }, reach: placeWidthMm ?? 36 })
        .then((value) => {
          if (active) setTarget(value);
        })
        .catch(() => {
          if (active) setTarget({ assigned: [], continuation: [] });
        });
    }
    return () => {
      active = false;
    };
  }, [lookup, targetX, targetY, c.seed, c.rank, sizeLayers, placeWidthMm, api.session.chains]);
  const send = (edits: PieceEdit[]) =>
    commit ? commit(edits) : void api.dispatch({ type: 'piece-edits', edits });
  // the click answers at once: «Saving…» until the worker has laid the edit (b9, Leah 7 Dec)
  const save = useSaving(!!held, api.inputs.edits);
  const section = c.operatorSection;
  const [fill, setFill] = useState(saved?.fill ?? section?.baseKind === 'fill');
  const [issueIndex, setIssueIndex] = useState(saved?.issueIndex ?? initialIssue);
  const [manual, setManual] = useState(saved?.manual ?? false);
  const [pin, setPin] = useState<PtMm | undefined>(saved?.pin);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);
  const [handles, setHandles] = useState<PtMm[]>(saved?.handles ?? []);
  const [gestures, setGestures] = useState<ElasticGesture[]>(saved?.gestures ?? []);
  const [proposal, setProposal] = useState<Proposal>();
  const [checked, setChecked] = useState<CornerPreview>();
  const [acceptPreview, setAcceptPreview] = useState(false);
  // stage 4 «route through points»: two clicks on the size's own marks, the outline between them
  // follows the marks
  const [routeMode, setRouteMode] = useState(false);
  const [pdfTrace, setPdfTrace] = useState<NonNullable<CornerSelection['pdfTrace']>>([]);
  const [routeFrom, setRouteFrom] = useState<PtMm>();
  const [routeTo, setRouteTo] = useState<PtMm>();
  // A7: what a click in route mode that chose nothing is told
  const [miss, setMiss] = useState<string | null>(null);
  const toolOn = routeMode || pointsOpen;
  useEffect(() => onTool?.(toolOn), [toolOn, onTool]);
  const preview = useRef(api.previewCorner);
  preview.current = api.previewCorner;
  const both = useMemo(
    () =>
      !place &&
      !section &&
      c.outcome === 'closed' &&
      c.guard?.status === 'held' &&
      c.cornerBase &&
      !sameReviewOutline(c.cornerBase.points, c.outer),
    [c, section],
  );
  // a closed fill the guard held with no assembly beside it is reviewed as the fill
  const fillOnly =
    !place && !section && !c.cornerBase && c.outcome === 'closed' && c.guard?.status === 'held';
  const onFill = (fill && both) || fillOnly;
  // a place: the outline as written, with the guard's remarks it carries (shown, not asked)
  const base = place
    ? placeBase(c)
    : section ?? (onFill && c.guard ? { points: c.outer, guard: c.guard } : c.cornerBase);
  const faultIssue = place ? undefined : base?.guard.issues[issueIndex] ?? base?.guard.issues[0];
  const issue = faultIssue ?? (place ? { kind: 'place' as const, at: place } : undefined);
  const fillLocations = useMemo(
    () => (fill && both && c.guard ? outlineLocations(c.guard.issues, c.outer) : []),
    [fill, both, c.guard, c.outer],
  );
  const at = issue?.at;
  const size = api.session.sizes?.run.sizes.find((s) => s.rank === c.rank);
  const [followMarks, setFollowMarks] = useState(false);
  const drawOnSheet = windowed && routeMode && (!place || !!sizeLayers) && !followMarks;
  const [strokeSegments, setStrokeSegments] = useState<CornerPreview['strokeSegments']>();
  const [drawMarks, setDrawMarks] = useState<PtMm[]>([]);
  useEffect(() => {
    let current = true;
    setDrawMarks([]);
    setStrokeSegments(undefined);
    if (drawOnSheet && at) {
      void preview
        .current({
          kind: 'corner',
          seed: c.seed,
          rank: c.rank,
          baseKind: place ? 'place' : fill || fillOnly ? 'fill' : undefined,
          issue: at,
          pin: at,
          handles: [],
          route: {},
        })
        .then(
          (r) => {
            if (current) {
              setDrawMarks(r.own);
              setStrokeSegments(r.strokeSegments);
            }
          },
          () => {},
        );
    }
    return () => {
      current = false;
    };
  }, [drawOnSheet, at, c.seed, c.rank, place, fill, fillOnly]);
  const pdfMode =
    !!place &&
    routeMode &&
    !drawOnSheet &&
    !followMarks &&
    !routeFrom &&
    (!sizeLayers ||
      api.session.files?.some(
        (file) => file.kind === 'pdf' && (size?.file == null || file.id === size.file),
      ));
  const sizeLabel = displaySize ?? size?.label ?? c.rank;
  const key =
    size &&
    api.session.chains?.classes
      .find((row) => row.id === size.classId)
      ?.evidence.find((e) => e.kind === 'legend-sample' && e.label === size.label);
  const swatch = key?.kind === 'legend-sample' && api.session.chains?.keySwatches?.[key.chain];
  const acceptKind = !section && onFill ? 'fill' : undefined;
  const acceptEdit = useMemo(() => acceptOutlineEdit(c, acceptKind), [c, acceptKind]);
  const editIndex = api.inputs.edits.findLastIndex((e) =>
    place
      ? e.kind === 'corner' && e.baseKind === 'place' && e.seed === c.seed && e.rank === c.rank
      : (e.kind === 'corner' || (e.kind === 'accept-outline' && c.operatorAccepted)) &&
        e.seed === c.seed &&
        e.rank === c.rank,
  );
  const undo = () => send(api.inputs.edits.filter((_, i) => i !== editIndex));
  useEffect(() => {
    let live = true;
    setProposal(undefined);
    setChecked(undefined);
    if (!at || (c.operatorCorner && !place)) return;
    // a place proposes nothing until the operator picks a tool
    if (place && !routeMode && !manual) return;
    async function suggest(at: PtMm) {
      const selection: CornerSelection = {
        issue: at,
        pin: pin ?? at,
        handles,
        baseKind: place ? 'place' : fill || fillOnly ? 'fill' : undefined,
      };
      const run = (s: CornerSelection) =>
        preview.current({ kind: 'corner', seed: c.seed, rank: c.rank, ...s });
      if (routeMode) {
        const routed = {
          ...selection,
          pin: routeFrom ?? at,
          handles: [],
          ...(drawOnSheet && !place ? { confirmTrace: true, keepForReview: true } : {}),
          ...(pdfMode || drawOnSheet ? { pdfTrace } : { route: { from: routeFrom, to: routeTo } }),
        };
        try {
          const result = await run(routed);
          if (live) setProposal({ selection: routed, result });
        } catch (e) {
          if (live)
            setProposal({ selection: routed, result: { own: [], handles: [], error: String(e) } });
        }
        return;
      }
      try {
        const printed = { ...selection, printed: true };
        let result;
        if (!manual) {
          result = await run(printed);
          if (!live) return;
          if (result.patch) {
            setProposal({ selection: printed, result });
            return;
          }
        }
        if (!pin) {
          if (!result?.own.length) result = await run(selection);
          if (!live) return;
          const distance = (p: PtMm) => Math.hypot(p.x - at.x, p.y - at.y);
          const nearest = result.own.reduce<PtMm | undefined>(
            (a, b) => (!a || distance(b) < distance(a) ? b : a),
            undefined,
          );
          if (!nearest) {
            setProposal({ selection, result });
            return;
          }
          selection.pin = nearest;
        }
        result = await run(selection);
        if (live && manual && !handles.length && !result.patch) {
          const traced = await run({ ...selection, printed: true });
          if (!live) return;
          if (traced.patch) {
            setProposal({
              selection: { ...selection, printed: true },
              result: { ...traced, handles: result.handles },
            });
            return;
          }
        }
        if (live) setProposal({ selection, result });
      } catch (e) {
        if (live) setProposal({ selection, result: { own: [], handles: [], error: String(e) } });
      }
    }
    void suggest(at);
    return () => {
      live = false;
    };
  }, [
    at,
    c.seed,
    c.rank,
    c.operatorCorner,
    section,
    manual,
    pin,
    handles,
    fill,
    fillOnly,
    routeMode,
    pdfMode,
    drawOnSheet,
    pdfTrace,
    routeFrom,
    routeTo,
    place,
  ]);

  useEffect(() => {
    let live = true;
    setChecked(undefined);
    if (!gestures.length || !proposal?.result.patch) return;
    const { selection, result } = proposal;
    void preview
      .current({
        kind: 'corner',
        seed: c.seed,
        rank: c.rank,
        ...selection,
        expectedPatch: result.patch,
        expectedBaseKey: result.baseKey,
        handles: result.handles,
        gestures,
      })
      .then(
        (value) => {
          if (live) setChecked(value);
        },
        (err) => {
          if (live) setChecked({ own: result.own, handles: result.handles, error: String(err) });
        },
      );
    return () => {
      live = false;
    };
  }, [gestures, proposal, c.seed, c.rank]);
  const reset = () => {
    setMiss(null);
    setProposal(undefined);
    setChecked(undefined);
    setGestures([]);
    setHandles([]);
    setPin(undefined);
    setSlot(null);
    setPdfTrace([]);
    setFollowMarks(false);
    setRouteFrom(undefined);
    setRouteTo(undefined);
  };
  // the window's «draw it myself» is the route through points (one tool, owner 8 Dec)
  useEffect(() => {
    if (!windowed || drawing === undefined || drawing === routeMode) return;
    reset();
    setPointsOpen(false);
    setManual(false);
    setRouteMode(drawing);
    if (drawing && saved?.trace) setPdfTrace(saved.trace);
    setMiss(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, windowed]);
  // while drawing: ⌘Z takes the last point back, Esc leaves without saving — caught before the
  // step's own undo and the wizard's Esc (which asks to discard the import)
  useEffect(() => {
    if (!windowed || !routeMode) return;
    const key = (e: KeyboardEvent) => {
      const undoKey = (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z';
      if (!undoKey && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setMiss(null);
      if (e.key === 'Escape') {
        onDrawing?.(false);
        return;
      }
      setProposal(undefined);
      if (pdfMode || drawOnSheet) setPdfTrace((old) => old.slice(0, -1));
      else if (routeTo) setRouteTo(undefined);
      else setRouteFrom(undefined);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [windowed, routeMode, pdfMode, drawOnSheet, routeTo, onDrawing]);
  const raw = proposal?.result;
  const after = useMemo(
    () => (raw?.patch && gestures.length ? deformCornerPath(raw.patch, gestures) : raw?.patch),
    [raw, gestures],
  );
  // what the window says around the editor (A2): a blue line is drawn, and it can be saved
  const now = gestures.length ? checked : raw;
  const nowAmbiguous = (raw?.strokeCount ?? 0) > 1;
  const proposalShown = !!after && (manual || routeMode || !(raw?.error || nowAmbiguous));
  const proposalOk = !!now?.patch && !now.error && !nowAmbiguous;
  useEffect(() => onProposal?.(proposalShown, proposalOk), [proposalShown, proposalOk, onProposal]);
  if (c.operatorCorner && !place)
    return (
      <div className='grid min-w-0 gap-2'>
        <OutlineCanvas
          sheet={api.session.sheet}
          renderPage={api.outlinePage}
          sizeLayers={sizeLayers}
          after={c.operatorCorner}
          afterClosed
        />
        <p>Blue: the outline confirmed for size {sizeLabel}.</p>
        <p role='status'>
          Operator confirmed
          {c.operatorAccepted && ' · accepted as shown, without a change to the outline'}
        </p>
        {c.operatorAccepted && (
          <WarningList
            issues={c.operatorAccepted.guard.issues}
            title='Warnings reviewed and accepted'
          />
        )}
        <div>
          <Button variant='secondary' size='xs' disabled={!!held} onClick={undo}>
            {c.operatorAccepted ? 'Undo acceptance' : 'Undo last edit'}
          </Button>
        </div>
      </div>
    );
  if (!base || !issue || !at) return null;
  // b9, Leah 7 Dec: a size cut exactly as another size takes no place edit — mend that size
  const copiedFrom = place ? c.operatorLine?.outlineOf : undefined;
  const copiedLabel =
    copiedFrom != null
      ? api.session.sizes?.run.sizes.find((s) => s.rank === copiedFrom)?.label ?? `#${copiedFrom}`
      : null;
  const hideTools = toolsHidden || copiedFrom != null;
  // the place edits of this size the worker did not lay (corner.ts applyPlaceEdits)
  const notLaid = place ? c.placeRefused ?? [] : [];
  const lastEdit = api.inputs.edits[editIndex];
  const matched =
    lastEdit?.kind !== 'corner' ||
    !lastEdit.expectedResultPatch ||
    c.operatorPatches?.some(
      (patch) =>
        patch.length === lastEdit.expectedResultPatch!.length &&
        patch.every((pt, i) => {
          const dest = lastEdit.expectedResultPatch![i];
          return Math.hypot(pt.x - dest.x, pt.y - dest.y) <= 1e-6;
        }),
    );
  const savedState = held
    ? 'saving'
    : !matched || notLaid.some((r) => r.edit === editIndex)
      ? 'refused'
      : 'saved';
  const result = gestures.length ? checked : raw;
  const busy = !result;
  // the place window shows the tools in its own column
  const portal = (node: React.ReactNode) => (actionsSlot ? createPortal(node, actionsSlot) : node);
  const toStatus = (node: React.ReactNode) => (statusSlot ? createPortal(node, statusSlot) : node);
  // place-panel mockup: in the window each tool is a line of the folded list with one line of what
  // it does
  const toolNote = (label: string, note: string) =>
    windowed ? (
      <span className='flex flex-col items-start text-left'>
        <span className='underline'>{label}</span>
        <span className='normal-case text-labelColor'>{note}</span>
      </span>
    ) : (
      label
    );
  const choose = (p: PtMm) => {
    setMiss(null);
    if (routeMode) {
      // first click: where the route starts; second: where it ends; a third starts again
      setProposal(undefined);
      if (!routeFrom || routeTo) {
        setRouteFrom(p);
        setRouteTo(undefined);
      } else setRouteTo(p);
      return;
    }
    reset();
    setManual(true);
    if (slot !== null && raw?.handles.length === 4) {
      setHandles(raw.handles.map((h, i) => (i === slot ? p : h)));
      setPin(proposal?.selection.pin);
    } else setPin(p);
  };
  const ambiguous = (raw?.strokeCount ?? 0) > 1;
  const unresolved = !manual && !routeMode && (!!raw?.error || ambiguous);
  const enabled = !!result?.patch && !result.error && !ambiguous && !held;
  // a route waiting for its clicks is told what to click — not refused (A7)
  const routeWaits =
    routeMode && (pdfMode || drawOnSheet ? pdfTrace.length < 2 : !(routeFrom && routeTo));
  const refused =
    !busy &&
    !unresolved &&
    (!routeWaits || (pdfMode && raw && raw.handles.length < pdfTrace.length)) &&
    result?.error
      ? pdfMode
        ? {
            reason: result.error,
            todo: '',
            at: 'points' as const,
          }
        : refusalWords(result.error, gestures.length > 0, routeMode, windowed)
      : null;
  // where the refused preview fails: the moved section, or the chosen points
  const refusedAt: PtMm[] | undefined = refused
    ? refused.at === 'points'
      ? result?.handles
      : after ?? result?.patch
    : undefined;
  // the window's main answer is the blue line (state 1) or «Save my line» (drawing)
  const primaryOut = !!(windowed && primarySlot && (!place || routeMode));
  const points = drawOnSheet
    ? pdfTrace.length
    : pdfMode
      ? raw?.handles.length ?? 0
      : (routeFrom ? 1 : 0) + (routeTo ? 1 : 0);
  // A7: the marks the route can use; when none lies in the picture on the side still to click,
  // say so and where the nearest one is
  const routeReach =
    routeMode && !pdfMode && !drawOnSheet && at && raw?.own
      ? reachWords(raw.own, at, routeFrom, routeTo)
      : null;
  const draft: CornerDraft = {
    manual,
    fill,
    issueIndex,
    pin,
    handles,
    gestures,
    ...(drawOnSheet ? { trace: pdfTrace } : {}),
  };
  const draftSaved = !!saved && JSON.stringify(draft) === JSON.stringify(saved);
  const canSaveDraft = (manual || gestures.length > 0) && !draftSaved;
  const saveDraft = () =>
    api.patchInputs((i) => ({ cornerDrafts: { ...i.cornerDrafts, [draftKey]: draft } }));
  const resumeDraft = () => {
    if (!saved) return;
    reset();
    setManual(saved.manual);
    setPointsOpen(saved.manual);
    setFill(saved.fill);
    setIssueIndex(saved.issueIndex);
    setPin(saved.pin);
    setHandles(saved.handles);
    setGestures(saved.gestures);
  };
  const discardDraft = () => {
    api.patchInputs((i) => {
      const remaining = { ...i.cornerDrafts };
      delete remaining[draftKey];
      return { cornerDrafts: remaining };
    });
    reset();
    setManual(false);
    setPointsOpen(false);
    setFill(section?.baseKind === 'fill');
    setIssueIndex(initialIssue);
  };
  // A blue route on the canvas (a proposal or a drag) is not what "Accept current outline" saves:
  // the first click hides it and shows the outline that will be saved, the second one saves it.
  const variantShown = !!after && !unresolved;
  const previewing = acceptPreview && variantShown;
  const acceptCurrent = () => {
    if (!acceptEdit || held) return;
    if (variantShown && !acceptPreview) {
      setAcceptPreview(true);
      return;
    }
    setAcceptPreview(false);
    save.start();
    send(withOutlineAcceptance(api.inputs.edits, acceptEdit));
  };
  const confirm = () => {
    if (!enabled || !proposal || !result || save.saving) return;
    save.start();
    send([
      ...api.inputs.edits,
      {
        kind: 'corner',
        seed: c.seed,
        rank: c.rank,
        ...proposal.selection,
        ...(!place ? { onReviewedBase: true } : {}),
        handles: raw?.handles ?? [],
        expectedPatch: raw?.patch,
        expectedResultPatch: result.patch,
        expectedBaseKey: raw?.baseKey,
        ...(gestures.length ? { gestures } : {}),
        ...(result.localOnly ? { acceptLocal: true } : {}),
      },
    ]);
  };
  return (
    <div className={windowed ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-2' : 'grid min-w-0 gap-2'}>
      {/* in the window «keep it» accepts the assembly: the fill is not offered beside it there */}
      {both && !windowed && (
        <div className='flex gap-2'>
          {['Assembly', 'Fill'].map((label, i) => (
            <Button
              variant='secondary'
              size='xs'
              key={label}
              aria-pressed={fill === !!i}
              onClick={() => {
                if (fill === !!i) return;
                reset();
                setManual(false);
                setPointsOpen(false);
                setFill(!!i);
                setIssueIndex(i ? 0 : initialIssue);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      {fillLocations.length > 1 && (
        <div className='flex flex-wrap gap-1'>
          {fillLocations.map((location, i) => (
            <Button
              variant='secondary'
              size='xs'
              key={i}
              aria-pressed={location.indices.includes(issueIndex)}
              onClick={() => {
                if (!location.indices.includes(issueIndex)) {
                  reset();
                  setIssueIndex(location.issue);
                }
              }}
            >
              {i + 1} · {location.label}
            </Button>
          ))}
        </div>
      )}
      {routeMode && !windowed && (
        <p>
          Click a printed mark of size {sizeLabel} on each side of the marked stretch, where the
          outline still follows the print. Between them the outline will follow the marks of size{' '}
          {sizeLabel} only.
        </p>
      )}
      {!unresolved && !routeMode && faultIssue && !windowed && (
        <p>
          {
            {
              corner_miss:
                'The current cut misses the printed corner. Follow both sides to their intersection.',
              corner_over:
                'The cut continues beyond the turn. Check where the two printed sides meet.',
              corner_blind:
                'One side of this corner lacks evidence for this size. Trace it to the next printed mark.',
              jump: 'The cut appears to switch size strokes. Follow the marked size on both sides of the overlap.',
              spur: 'The cut turns back near this mark. Check the continuation along the outer stroke.',
              jog: 'The cut steps sideways here. Check that it follows the same printed row through the step.',
              own: 'This section has too few marks of the selected size. Inspect the printed row on both sides.',
            }[faultIssue.kind]
          }
        </p>
      )}
      {/* what the operator decides with comes before the canvas: the wheel over the canvas zooms
          and does not scroll the panel, so buttons under it were out of reach on a short window */}
      {portal(
        // in the window the wrappers step aside (contents): its tools are siblings of the window's
        // own («shared by sizes»), so «Adjust corner points» can be the last of them (b9 г)
        <div data-review-actions className={windowed ? 'contents' : 'grid gap-2'}>
          {copiedFrom != null &&
            toStatus(
              <div role='alert' data-testid='place-copied' className='grid gap-1'>
                <p className='font-bold'>{`This size is cut exactly as size ${copiedLabel} — mend size ${copiedLabel}, or undo that first.`}</p>
                <Button
                  variant='secondary'
                  size='xs'
                  disabled={!!held}
                  onClick={() =>
                    send([
                      ...api.inputs.edits,
                      { kind: 'outline-of', seed: c.seed, rank: c.rank, from: null },
                    ])
                  }
                >
                  {`Undo the outline of size ${copiedLabel}`}
                </Button>
              </div>,
            )}
          {notLaid.length > 0 &&
            !held &&
            toStatus(
              <div role='alert' data-testid='place-not-laid' className='grid gap-1'>
                {notLaid.map((r) => (
                  <div key={r.edit} className='flex flex-wrap items-center gap-2'>
                    <p className='font-bold text-error'>{`Not saved — ${r.error}`}</p>
                    <Button
                      variant='secondary'
                      size='xs'
                      onClick={() => send(api.inputs.edits.filter((_, i) => i !== r.edit))}
                    >
                      remove this edit
                    </Button>
                  </div>
                ))}
              </div>,
            )}
          {(!place || routeMode || manual) && refused ? (
            // b9, 7 Dec (A4): a preview that cannot be saved says so, marks where on the picture,
            // and says what to do — not a plain line where the hint was
            <div role='alert' data-testid='preview-refused' className='grid gap-0.5'>
              {(!refusedAt?.length || !windowed) && (
                <p className='text-error'>{oneLine(refused.reason)}</p>
              )}
              {drawOnSheet ? (
                <p>
                  {result?.error?.includes('outside the trace')
                    ? 'Extend your line past the red circle, then rejoin the cut.'
                    : refused.todo || 'Adjust the line and rejoin the cut on both sides.'}
                </p>
              ) : (
                refused.todo && <p>{refused.todo}</p>
              )}
              {result?.remaining != null && !windowed && (
                <p>{`Preview issues ${base.guard.issues.length} → ${result.remaining}`}</p>
              )}
            </div>
          ) : (
            (!place || routeMode || manual) &&
            // the window says nothing while the preview is fine: the blue line is the answer
            // nor when the tracing gave up: no blue line, and the answers below say what is left
            // (b9, 7 Dec: a)
            !(windowed && !busy && (unresolved || !result?.error)) && (
              <p role='status'>
                {busy
                  ? 'Checking the proposed stroke…'
                  : ambiguous
                    ? 'Multiple printed routes fit. The importer could not establish a unique continuation.'
                    : unresolved
                      ? `Automatic tracing could not verify the continuation. Mark another section or route through points${absentActions(c).length ? ', or answer in the panel header: not in this piece, not in this file' : ''}.`
                      : result?.error ??
                        (result?.localOnly
                          ? 'The marked section is supported. Other parts still need review.'
                          : 'The proposed section passes the outline checks.')}
                {result?.remaining != null &&
                  !windowed &&
                  ` · Preview issues ${base.guard.issues.length} → ${result.remaining}`}
              </p>
            )
          )}
          {routeMode && (miss || routeReach) && (
            <p role='status' data-testid='route-miss' className='font-bold'>
              {miss ?? routeReach}
            </p>
          )}
          {routeMode && result?.route && !windowed && (
            <p role='status' data-route-measure>
              {`Route along the marks of size ${sizeLabel}: ${result.route.mm.toFixed(1)} mm · longest gap between its marks ${result.route.gapMm.toFixed(1)} mm — the most the new stretch can be off its print`}
            </p>
          )}
          {!busy && !!result?.left?.length && windowed && !refused && (
            <p data-testid='not-offered'>{notOfferedWords(result.left)}</p>
          )}
          {!busy && !!result?.left?.length && !windowed && (
            <p>
              Not kept because of:{' '}
              {result.left
                .map(
                  (f) =>
                    `${guardLabels[f.kind]}${f.mm != null ? ` ${f.mm.toFixed(2)} mm` : ''} (${f.why})`,
                )
                .join('; ')}
            </p>
          )}
          <div className={windowed ? 'contents' : 'flex flex-wrap gap-2'}>
            {/* a place shows one tool at a time: the others step aside while it is open (b9 A) */}
            {!windowed && !(place && (routeMode || hideTools)) && (
              <Button
                variant='secondary'
                size='xs'
                // b9, 7 Dec (г): in the window the corner points are the last tool
                className={windowed ? 'order-last justify-start !text-left' : undefined}
                aria-pressed={pointsOpen}
                disabled={!!held || (pointsOpen && busy)}
                onClick={() => {
                  if (pointsOpen && after) {
                    saveDraft();
                    setSlot(null);
                  } else if (pointsOpen || !manual) {
                    reset();
                    setManual(!pointsOpen);
                  }
                  setPointsOpen(!pointsOpen);
                }}
              >
                {pointsOpen
                  ? place
                    ? 'Cancel'
                    : after
                      ? 'Use suggested stroke'
                      : 'Back to suggested stroke'
                  : toolNote(
                      'Adjust corner points',
                      "Move the corner's points onto the printed marks.",
                    )}
              </Button>
            )}
            {!windowed && !(place && (pointsOpen || hideTools)) && (
              <Button
                variant='secondary'
                size='xs'
                className={windowed ? 'justify-start !text-left' : undefined}
                aria-pressed={routeMode}
                disabled={!!held}
                onClick={() => {
                  reset();
                  setPointsOpen(false);
                  setManual(false);
                  setRouteMode(!routeMode);
                }}
              >
                {routeMode
                  ? place
                    ? 'Cancel'
                    : 'Back to suggested stroke'
                  : toolNote('Route through points', 'Click the points the line must pass.')}
              </Button>
            )}
            {!!gestures.length && (
              <Button
                variant='secondary'
                size='xs'
                onClick={() => {
                  setChecked(undefined);
                  setGestures((old) => old.slice(0, -1));
                }}
              >
                Undo drag
              </Button>
            )}
            {editIndex >= 0 &&
              (windowed && statusSlot ? (
                toStatus(
                  <p role='status' data-testid='saved-before'>
                    {savedState === 'saving' ? (
                      'Saving… '
                    ) : savedState === 'refused' ? (
                      'The last edit could not be applied to this outline. '
                    ) : (
                      <>
                        <span className='font-bold text-success'>Saved ✓</span>
                        {` Last saved edit on size ${sizeLabel}. `}
                      </>
                    )}
                    <Button variant='underline' size='xs' className='inline' onClick={undo}>
                      Undo
                    </Button>
                  </p>,
                )
              ) : (
                <>
                  {windowed && savedState !== 'refused' && (
                    <p role='status' data-testid='saved-before' className='font-bold'>
                      {savedState === 'saving'
                        ? 'Saving…'
                        : 'Saved ✓ — your edit on this size is in the outline. The blue line here is a new proposal for what is left.'}
                    </p>
                  )}
                  <Button variant='secondary' size='xs' onClick={undo}>
                    Undo the saved edit
                  </Button>
                </>
              ))}
          </div>
          {draftSaved && !windowed && (
            <p role='status'>Saved in this import. Reopen this issue to continue editing.</p>
          )}
          {pointsOpen && (
            <div>
              Select a point, then its printed mark.
              <div className='flex flex-wrap gap-1'>
                {[0, 1, 2, 3].map((i) => (
                  <Button
                    variant='secondary'
                    size='xs'
                    key={i}
                    aria-pressed={slot === i}
                    onClick={() => setSlot(i)}
                  >
                    Point {i + 1}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className='flex flex-wrap gap-2'>
            {!place && !windowed && (manual || gestures.length > 0 || saved) && (
              <Button
                variant='secondary'
                size='xs'
                disabled={!canSaveDraft || !!held}
                onClick={saveDraft}
              >
                {draftSaved ? 'Draft saved' : 'Save draft'}
              </Button>
            )}
            {!place && !windowed && saved && !draftSaved && (
              <Button variant='secondary' size='xs' onClick={resumeDraft}>
                Resume saved draft
              </Button>
            )}
            {!place && !windowed && saved && (
              <Button variant='secondary' size='xs' onClick={discardDraft}>
                Discard draft
              </Button>
            )}
            {!primaryOut && (!place || ((routeMode || manual) && enabled)) && (
              <Button
                variant='main'
                size='xs'
                disabled={!enabled || previewing || save.saving}
                onClick={confirm}
              >
                {save.saving
                  ? 'Saving…'
                  : place
                    ? 'Save the mended line'
                    : result?.localOnly
                      ? 'Save section'
                      : windowed
                        ? 'Use the suggested line'
                        : 'Confirm outline'}
              </Button>
            )}
            {/* in the window «the cut is right — keep it» is this same edit: one button, not two */}
            {!place && !windowed && (
              <Button
                variant={previewing ? 'main' : 'secondary'}
                size='xs'
                disabled={!acceptEdit || !!held || save.saving}
                onClick={acceptCurrent}
              >
                {save.saving
                  ? 'Saving…'
                  : previewing
                    ? 'Accept this outline'
                    : 'Accept current outline'}
              </Button>
            )}
            {previewing && (
              <Button variant='secondary' size='xs' onClick={() => setAcceptPreview(false)}>
                Back to proposal
              </Button>
            )}
            {onLeave && !place && (
              <Button variant='secondary' size='xs' onClick={onLeave}>
                Leave open
              </Button>
            )}
          </div>
          {save.state && save.state !== 'saving' && (
            <p role='status' data-testid='save-state' className='font-bold'>
              {SAVE_WORDS[save.state]}
            </p>
          )}
          {!acceptEdit && !place && !windowed && (
            <p role='note'>{whyNotAcceptable(c, acceptKind)}</p>
          )}
        </div>,
      )}
      {result?.reviewWarning && (
        <p role='status' className='text-small'>
          {oneLine(result.reviewWarning)}
        </p>
      )}
      {primaryOut &&
        (enabled || routeMode) &&
        createPortal(
          <Button
            variant='main'
            size='lg'
            className='w-full !text-left'
            disabled={!enabled || previewing || save.saving}
            data-testid='place-use-suggested'
            onClick={confirm}
          >
            <span className='flex items-center gap-2 uppercase'>
              <span aria-hidden className='inline-block w-4 border-t-2 border-warning' />
              {save.saving
                ? 'Saving…'
                : routeMode
                  ? 'Save my line'
                  : toolOn
                    ? 'Save the mended line'
                    : result?.localOnly
                      ? 'Use the blue line for this section'
                      : 'Use the blue line'}
            </span>
            <span className='block normal-case opacity-70'>
              {routeMode
                ? result?.reviewWarning
                  ? `${points} points · save this section · other checks remain`
                  : `${points} ${points === 1 ? 'point' : 'points'}${enabled ? (pdfMode ? ' · review your line on the PDF' : drawOnSheet ? ' · confirm this section' : ' · checked against the print') : ''}`
                : toolOn
                  ? 'The line you mended, checked against the print.'
                  : 'Both sides run to their printed corner.'}
            </span>
          </Button>,
          primarySlot,
        )}
      {(pdfMode || (windowed && (target || swatch))) && (
        <div className='flex flex-wrap items-center gap-2 text-xs'>
          {target && (
            <span className='inline-flex items-center gap-2' data-testid='target-print-label'>
              {target.assigned.length ? (
                <>
                  <span className='inline-block w-5' style={{ borderTop: '4px solid #0f7a34' }} />
                  Target stroke · size {sizeLabel}
                </>
              ) : (
                `Target stroke unknown here · size ${sizeLabel}`
              )}
            </span>
          )}
          {swatch && (
            <span className='inline-flex items-center gap-2'>
              PDF key · {sizeLabel}
              <LineSwatchView
                swatch={swatch}
                widthMm={28}
                title={`PDF key for size ${sizeLabel}`}
              />
            </span>
          )}
          {pdfMode && (
            <span role='status'>
              {pdfTrace.length
                ? `Your line · size ${sizeLabel}`
                : 'Click either side of the marked place. The ends join the cut automatically.'}
            </span>
          )}
          {pdfMode && pdfTrace.length > 0 && (
            <Button variant='secondary' size='xs' onClick={reset}>
              Restart line
            </Button>
          )}
        </div>
      )}
      {windowed &&
        routeMode &&
        (!place || sizeLayers) &&
        portal(
          <div className='flex flex-wrap gap-3'>
            {drawOnSheet && pdfTrace.length > 0 && !enabled && (
              <Button variant='secondary' size='xs' disabled={draftSaved} onClick={saveDraft}>
                {draftSaved ? 'Draft saved for this place' : 'Save line as draft'}
              </Button>
            )}
            {drawOnSheet && (
              <Button
                variant='underline'
                size='xs'
                disabled={!pdfTrace.length}
                onClick={() => {
                  setProposal(undefined);
                  setPdfTrace((old) => old.slice(0, -1));
                }}
              >
                Undo point
              </Button>
            )}
            <Button
              variant='underline'
              size='xs'
              onClick={() => {
                setProposal(undefined);
                setMiss(null);
                setFollowMarks(!followMarks);
              }}
            >
              {followMarks ? 'Draw point by point' : 'Follow printed marks instead'}
            </Button>
          </div>,
        )}
      <OutlineCanvas
        legendOutside={windowed}
        simple={windowed}
        footer={windowed ? legend : undefined}
        fileInk={!!place}
        issueWidthMm={place ? placeWidthMm ?? 36 : undefined}
        sheet={api.session.sheet}
        renderPage={api.outlinePage}
        sizeLayers={sizeLayers}
        issue={at}
        issueLabel={faultIssue ? guardLabels[faultIssue.kind] : undefined}
        strokeSegments={strokeSegments}
        savedPatches={c.operatorPatches}
        before={base.points}
        after={unresolved || previewing ? undefined : after ?? (pdfMode ? raw?.handles : undefined)}
        refused={
          refused && refusedAt?.length
            ? { points: refusedAt, kind: refused.at, reason: oneLine(refused.reason) }
            : undefined
        }
        own={drawOnSheet ? drawMarks : raw?.own}
        handles={
          pdfMode || ((pointsOpen || routeMode) && !previewing && !windowed)
            ? raw?.handles
            : undefined
        }
        vertex={unresolved || previewing || gestures.length ? undefined : raw?.vertex}
        pin={pointsOpen && !previewing ? proposal?.selection.pin : undefined}
        onPick={!pdfMode && (pointsOpen || routeMode) && !previewing ? choose : undefined}
        targetPrint={target}
        pdfStart={pdfTrace[0]}
        onPickPdf={
          pdfMode
            ? (pick) => {
                setMiss(null);
                setProposal(undefined);
                setPdfTrace((old) => [
                  ...old.slice(
                    0,
                    raw?.error && raw.handles.length < old.length ? raw.handles.length : old.length,
                  ),
                  pick,
                ]);
              }
            : undefined
        }
        drawnPoints={drawOnSheet ? pdfTrace.map((pick) => pick.at) : undefined}
        onDrawPoint={
          drawOnSheet
            ? (at) => {
                setProposal(undefined);
                setPdfTrace((old) => [...old, { at, radius: 0, free: true }]);
              }
            : undefined
        }
        marksShown={routeMode && !pdfMode}
        onMiss={
          !pdfMode && routeMode ? () => setMiss('Pick a circled mark for this size.') : undefined
        }
        onDrag={
          // in the window a drag moves the picture (owner, 8 Dec)
          !windowed && after && result && !unresolved && !previewing
            ? (from, to, radiusMm) => {
                setChecked(undefined);
                setGestures((old) => [...old, { from, to, radiusMm }]);
              }
            : undefined
        }
      />
      {!place && !windowed && (
        <p>
          Red dashed: current outline of size {sizeLabel}
          {previewing ? ' — this is what will be saved.' : '.'}
          {variantShown && !previewing && ' Blue: proposed change, not saved.'}
          {sizeLayers
            ? ` Isolate size ${sizeLabel} to see its printed stroke in green.`
            : ` No confirmed printed stroke of size ${sizeLabel} is available here — compare the red outline with the source PDF ("Source only").`}
        </p>
      )}
      {!place && !windowed && (
        <WarningList issues={base.guard.issues} title='Warnings on this outline' />
      )}
    </div>
  );
}

/**
 * A preview the checks refuse, in the operator's words (b9, 7 Dec, A4): the reason, what to do,
 * and whether the picture marks the moved section or the chosen points. The reason is the
 * check's own sentence; nothing here decides whether it can be saved.
 */
/**
 * The outline a place window edits: the size as written, with the guard's remarks when it has any.
 * An outline the operator closed (a stretch, «use the outline of size M», as drawn) on a size whose
 * fill leaked carries no guard — its window still draws the cut (owner, 7 Dec, palto P03_L: «нет
 * канваса — нечего править»: the picture was empty, the legend alone).
 */
export function placeBase(c: PieceCandidate): { points: PtMm[]; guard: GuardVerdict } | undefined {
  const points = placeOutline(c);
  if (!points) return undefined;
  return {
    points,
    guard: c.operatorAccepted?.guard ?? c.guard ?? { status: 'not-judged', issues: [] },
  };
}

/** The place window's picture across: 36 mm, or the whole gap of the print the place lies in,
 *  whichever side of it the place is, with 18 mm of print beyond each end. */
export const placeWidthMm = (gapMm: number | undefined) => 36 + 2 * (gapMm ?? 0);

export function refusalWords(
  error: string,
  dragged: boolean,
  routing = false,
  windowed = false,
): { reason: string; todo: string; at: 'section' | 'points' } {
  const [reason, ...rest] = error.split(/(?<=\.)\s+/);
  const own = rest.join(' ');
  const clean = reason.replace(/\.$/, '');
  if (
    /repeated marks|points? 1 and 4|distinct points|four printed points|sides do not meet/i.test(
      error,
    )
  )
    return {
      reason: clean,
      todo: own || 'choose the points again on the same printed row of this size.',
      at: 'points',
    };
  return {
    reason: clean,
    todo:
      own ||
      (windowed
        ? routing
          ? 'click other points of the printed line of this size.'
          : 'draw it yourself using the manual line tool.'
        : routing
          ? 'click other marks, or press «Back to suggested stroke».'
          : dragged
            ? 'press «Undo drag», or use «Route through points» to follow the marks of this size.'
            : 'choose other points, or use «Route through points» to follow the marks of this size.'),
    at: 'section',
  };
}

/** The window's one line (owner, 8 Dec): the check's reason without sheet coordinates — the
 *  picture marks the place — nor its «the marked one». */
export const oneLine = (reason: string) =>
  reason
    .replace(/\s*at \(-?[\d.]+,\s*-?[\d.]+\)/g, '')
    .replace(/,\s*the marked one/g, '')
    .trim();

const RADIUS_IN_PICTURE_MM = 18;

/**
 * Route through points (b9, 7 Dec A7): when the picture (36 mm round the place) holds no mark of
 * the size on the side still to click, say so and which way the nearest one lies. Null when the
 * picture has one. Before the first click: any mark; after it: one past the place from the first.
 */
export function reachWords(
  marks: readonly PtMm[],
  at: PtMm,
  from: PtMm | undefined,
  to: PtMm | undefined,
): string | null {
  if (from && to) return null;
  const past = (m: PtMm) =>
    !from || (m.x - at.x) * (at.x - from.x) + (m.y - at.y) * (at.y - from.y) > 0;
  const ok = marks.filter(past);
  const d = (m: PtMm) => Math.hypot(m.x - at.x, m.y - at.y);
  if (ok.some((m) => d(m) <= RADIUS_IN_PICTURE_MM)) return null;
  const which = from ? 'past the marked place' : '';
  if (!ok.length)
    return `No printed mark of this size ${which || 'near this place'}: the route cannot be drawn here.`;
  const n = ok.reduce((a, b) => (d(b) < d(a) ? b : a));
  const dx = n.x - at.x;
  const dy = n.y - at.y;
  const way = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'up' : 'down';
  return `No printed mark of this size ${which ? `${which} ` : ''}in this picture: the nearest is ${Math.round(d(n))} mm ${way} — zoom out (mouse wheel) to reach it.`;
}

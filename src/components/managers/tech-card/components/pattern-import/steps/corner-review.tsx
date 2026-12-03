import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'ui';
import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import { sameReviewOutline } from 'lib/pattern-import/pieces/ink-contour/source-span';
import type { CornerSelection, CornerPreview } from 'lib/pattern-import/pieces/ink-contour/corner';
import {
  deformCornerPath,
  type ElasticGesture,
} from 'lib/pattern-import/pieces/ink-contour/elastic-path';
import type { ImportSessionApi } from '../use-import-session';
import { OutlineCanvas, outlineSizeLayers } from './outline-canvas';
import { guardLabels } from './outline-reasons';

type Props = {
  api: ImportSessionApi;
  candidate: PieceCandidate;
  initialIssue?: number;
  onLeave?: () => void;
};

type Proposal = {
  selection: CornerSelection;
  result: CornerPreview;
};

export function CornerReview({ api, candidate: c, initialIssue = 0, onLeave }: Props) {
  const sizeLayers = useMemo(
    () => outlineSizeLayers(api.session, c.seed, c.rank),
    [api.session, c.seed, c.rank],
  );
  const section = c.operatorSection;
  const [fill, setFill] = useState(section?.baseKind === 'fill');
  const [issueIndex, setIssueIndex] = useState(initialIssue);
  const [manual, setManual] = useState(false);
  const [pin, setPin] = useState<PtMm>();
  const [slot, setSlot] = useState<number | null>(null);
  const [handles, setHandles] = useState<PtMm[]>([]);
  const [gestures, setGestures] = useState<ElasticGesture[]>([]);
  const [proposal, setProposal] = useState<Proposal>();
  const [checked, setChecked] = useState<CornerPreview>();
  const preview = useRef(api.previewCorner);
  preview.current = api.previewCorner;
  const both = useMemo(
    () =>
      !section &&
      c.outcome === 'closed' &&
      c.guard?.status === 'held' &&
      c.cornerBase &&
      !sameReviewOutline(c.cornerBase.points, c.outer),
    [c, section],
  );
  const base =
    section ?? (fill && both && c.guard ? { points: c.outer, guard: c.guard } : c.cornerBase);
  const issue = base?.guard.issues[issueIndex] ?? base?.guard.issues[0];
  const at = issue?.at;
  const editIndex = api.inputs.edits.findLastIndex(
    (e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank,
  );
  const undo = () =>
    void api.dispatch({
      type: 'piece-edits',
      edits: api.inputs.edits.filter((_, i) => i !== editIndex),
    });
  useEffect(() => {
    let live = true;
    setProposal(undefined);
    setChecked(undefined);
    if (!at || c.operatorCorner) return;
    async function suggest(at: PtMm) {
      const selection: CornerSelection = {
        issue: at,
        pin: pin ?? at,
        handles,
        baseKind: fill ? 'fill' : undefined,
      };
      const run = (s: CornerSelection) =>
        preview.current({ kind: 'corner', seed: c.seed, rank: c.rank, ...s });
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
        if (live) setProposal({ selection, result });
      } catch (e) {
        if (live) setProposal({ selection, result: { own: [], handles: [], error: String(e) } });
      }
    }
    void suggest(at);
    return () => {
      live = false;
    };
  }, [at, c.seed, c.rank, c.operatorCorner, section, manual, pin, handles, fill]);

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
    setProposal(undefined);
    setChecked(undefined);
    setGestures([]);
    setHandles([]);
    setPin(undefined);
    setSlot(null);
  };
  const raw = proposal?.result;
  const after = useMemo(
    () => (raw?.patch && gestures.length ? deformCornerPath(raw.patch, gestures) : raw?.patch),
    [raw, gestures],
  );
  if (c.operatorCorner)
    return (
      <div>
        <OutlineCanvas
          sheet={api.session.sheet}
          renderPage={api.outlinePage}
          after={c.operatorCorner}
          afterClosed
        />
        Operator-confirmed outline{' '}
        <Button variant='secondary' size='xs' disabled={!!api.session.busy} onClick={undo}>
          Undo last edit
        </Button>
      </div>
    );
  if (!base || !issue || !at) return null;
  const result = gestures.length ? checked : raw;
  const busy = !result;
  const choose = (p: PtMm) => {
    reset();
    setManual(true);
    if (slot !== null && raw?.handles.length === 4) {
      setHandles(raw.handles.map((h, i) => (i === slot ? p : h)));
      setPin(proposal?.selection.pin);
    } else setPin(p);
  };
  const ambiguous = (raw?.strokeCount ?? 0) > 1;
  const unresolved = !manual && (!!raw?.error || ambiguous);
  const enabled = !!result?.patch && !result.error && !ambiguous && !api.session.busy;
  const confirm = () => {
    if (!enabled || !proposal || !result) return;
    void api.dispatch({
      type: 'piece-edits',
      edits: [
        ...api.inputs.edits,
        {
          kind: 'corner',
          seed: c.seed,
          rank: c.rank,
          ...proposal.selection,
          handles: raw?.handles ?? [],
          expectedPatch: raw?.patch,
          expectedResultPatch: result.patch,
          expectedBaseKey: raw?.baseKey,
          ...(gestures.length ? { gestures } : {}),
          ...(result.localOnly ? { acceptLocal: true } : {}),
        },
      ],
    });
  };
  return (
    <div className='grid min-w-0 gap-2'>
      {both && (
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
                setFill(!!i);
                setIssueIndex(i ? 0 : initialIssue);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      {fill && both && base.guard.issues.length > 1 && (
        <div className='flex flex-wrap gap-1'>
          {base.guard.issues.map((f, i) => (
            <Button
              variant='secondary'
              size='xs'
              key={i}
              aria-pressed={i === issueIndex}
              onClick={() => {
                if (i !== issueIndex) {
                  reset();
                  setIssueIndex(i);
                }
              }}
            >
              {i + 1} · {guardLabels[f.kind]}
            </Button>
          ))}
        </div>
      )}
      {!unresolved && (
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
            }[issue.kind]
          }
        </p>
      )}
      <OutlineCanvas
        sheet={api.session.sheet}
        renderPage={api.outlinePage}
        sizeLayers={sizeLayers}
        issue={at}
        issueLabel={guardLabels[issue.kind]}
        before={base.points}
        after={unresolved ? undefined : after}
        own={raw?.own}
        handles={manual ? raw?.handles : undefined}
        vertex={unresolved || gestures.length ? undefined : raw?.vertex}
        pin={manual ? proposal?.selection.pin : undefined}
        onPick={manual ? choose : undefined}
        onDrag={
          after && result && !unresolved
            ? (from, to, radiusMm) => {
                setChecked(undefined);
                setGestures((old) => [...old, { from, to, radiusMm }]);
              }
            : undefined
        }
      />
      <p role='status'>
        {busy
          ? 'Checking the proposed stroke…'
          : ambiguous
            ? 'Multiple printed routes fit. The importer could not establish a unique continuation.'
            : unresolved
              ? 'Automatic tracing could not verify the continuation. This size stays open for reconstruction.'
              : result?.error ??
                (result?.localOnly
                  ? 'The marked section is supported. Other parts still need review.'
                  : 'The proposed section passes the outline checks.')}
        {result?.remaining != null &&
          ` · Outline issues ${base.guard.issues.length} → ${result.remaining}`}
      </p>
      <div className='flex flex-wrap gap-2'>
        <Button
          variant='secondary'
          size='xs'
          aria-pressed={manual}
          onClick={() => {
            reset();
            setManual(!manual);
          }}
        >
          {manual ? 'Use suggested stroke' : 'Adjust corner points'}
        </Button>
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
        {editIndex >= 0 && (
          <Button variant='secondary' size='xs' onClick={undo}>
            Undo saved edit
          </Button>
        )}
      </div>
      {manual && (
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
        <Button variant='main' size='xs' disabled={!enabled} onClick={confirm}>
          {result?.localOnly ? 'Save section' : 'Confirm outline'}
        </Button>
        {onLeave && (
          <Button variant='secondary' size='xs' onClick={onLeave}>
            Leave open
          </Button>
        )}
      </div>
    </div>
  );
}

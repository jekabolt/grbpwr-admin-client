import { useEffect, useMemo, useRef, useState } from 'react';
import { BackLink, Button, Text } from 'ui';
import type { PieceCandidate, PieceEdit, PieceFamily, Seed } from 'lib/pattern-import/types';
import {
  absentActions,
  leaveOutConsequence,
  type AbsentAction,
} from 'lib/pattern-import/pieces/absent-size';
import type { Fault } from 'lib/pattern-import/pieces/guard/geometry';
import type { ImportSessionApi } from '../use-import-session';
import { Panel, SplitStage, useQuizSlot } from '../ui-bits';
import { bboxOf } from 'lib/pattern-import/pieces/geom';
import { heldOpened } from 'lib/pattern-import/pieces/stretch';
import { outlineReference } from './outline-reference';
import { CornerReview } from './corner-review';
import { OutlineCanvas, outlineSizeLayers } from './outline-canvas';
import {
  guardLabels,
  leakReason,
  outlineLocations,
  outlineReason,
  worstWords,
} from './outline-reasons';
import { SharedOutlineReviewForm } from './shared-outline-review';

type Target = NonNullable<ImportSessionApi['session']['outlineReviewTarget']>;
type Session = ImportSessionApi['session'];
type ReviewRow = {
  family: PieceFamily;
  seed?: Seed;
  candidate?: PieceCandidate;
  label: string;
  reason: string;
  issues: Fault[];
  /** The size's own outline check (the row's places may be on the corner base's). */
  remarks: Fault[];
  locations: ReturnType<typeof outlineLocations>;
  savedEdit: boolean;
};

function keyOf(seed: number, rank?: number) {
  return `${seed}/${rank ?? 'shared'}`;
}

function reviewRows(session: Session, edits: PieceEdit[]): ReviewRow[] {
  const { pieces } = session;
  if (!pieces) return [];
  const labels = new Map(session.sizes?.run.sizes.map((s) => [s.rank, s.label]));
  const seeds = new Map(pieces.seeds.map((s) => [s.id, s]));
  const edited = new Set(
    edits.flatMap((e) => (e.kind === 'corner' ? [keyOf(e.seed, e.rank)] : [])),
  );
  const printed =
    Object.keys(session.chains?.printedInk ?? {}).length > 0 ||
    pieces.families.some((f) => f.candidates.some((c) => c.cornerBase));
  const result: ReviewRow[] = [];
  for (const family of pieces.families) {
    const seed = seeds.get(family.seed);
    const name = seed?.text?.text || `Piece ${family.seed}`;
    const shared = family.sharedOutline;
    if (shared) {
      result.push({
        family,
        seed,
        label: `${name} · shared outer contour · ${shared.sizes.length} sizes`,
        reason: shared.confirmed ? 'Operator confirmed' : 'Confirm the shared outer contour',
        issues: [],
        remarks: [],
        locations: [],
        savedEdit: shared.confirmed,
      });
      continue;
    }
    for (const c of family.candidates) {
      const confirmed = !!c.operatorCorner;
      const savedEdit = edited.has(keyOf(c.seed, c.rank));
      if (
        !confirmed &&
        !c.operatorSection &&
        !savedEdit &&
        (c.adjacentGrade ||
          c.guard?.status === 'ready' ||
          (!printed && c.outcome === 'closed' && c.guard?.status !== 'held'))
      )
        continue;
      const base = c.operatorSection ?? c.cornerBase;
      const issues =
        confirmed || (!base && !c.outer.length) ? [] : base?.guard.issues ?? c.guard?.issues ?? [];
      result.push({
        family,
        seed,
        candidate: c,
        label: `${name} · size ${labels.get(c.rank) ?? c.rank}${confirmed ? ' · operator confirmed' : ''}${c.operatorAbsent ? ` · ${absentWords(c.operatorAbsent.reason)}` : ''}`,
        reason: c.operatorAbsent
          ? `Marked ${absentWords(c.operatorAbsent.reason)}: the size is left out of this piece's cut`
          : c.operatorSection
            ? 'Section confirmed · outline open'
            : !base && !c.outer.length
              ? c.gradeHint?.pred.length
                ? 'Inspect grade estimate'
                : 'Outer contour unavailable'
              : outlineReason(c),
        issues,
        remarks: confirmed ? [] : c.guard?.issues ?? [],
        locations: outlineLocations(issues, base?.points ?? c.outer),
        savedEdit,
      });
    }
  }
  return result;
}

const absentWords = (r: AbsentAction['kind']) =>
  r === 'not-in-piece' ? 'not in this piece' : 'not in this file';

/**
 * Stage 2: an open size with nothing to close — «not in this piece» / «not in this file» on the
 * pair's card; on a size already marked, the undo (the size waits for the operator again).
 */
function AbsentActions({
  api,
  candidate: c,
}: {
  api: ImportSessionApi;
  candidate: PieceCandidate;
}) {
  const busy = !!api.session.busy;
  const [fileAsk, setFileAsk] = useState(false);
  if (c.operatorAbsent)
    return (
      <Button
        disabled={busy}
        onClick={() =>
          void api.dispatch({
            type: 'piece-edits',
            edits: api.inputs.edits.filter(
              (e) => !(e.kind === 'absent-size' && e.seed === c.seed && e.rank === c.rank),
            ),
          })
        }
      >
        Undo: the size is here
      </Button>
    );
  const actions = absentActions(c);
  if (!actions.length) return null;
  const size =
    api.session.sizes?.run.sizes.find((z) => z.rank === c.rank)?.label ?? `#${c.rank + 1}`;
  if (fileAsk)
    return (
      <div className='flex flex-col items-end gap-1'>
        <Text size='micro' component='p' role='note'>
          {leaveOutConsequence(size)}
        </Text>
        <div className='flex gap-2'>
          <Button disabled={busy} onClick={() => setFileAsk(false)}>
            cancel
          </Button>
          <Button disabled={busy} onClick={() => void api.dispatch({ type: 'back', to: 'sizes' })}>
            {`leave out ${size} on sizes`}
          </Button>
        </div>
      </div>
    );
  return (
    <div className='flex gap-2'>
      {actions.map((a) => (
        <Button
          key={a.kind}
          disabled={busy}
          onClick={() =>
            a.kind === 'not-in-piece' ? void api.editPieces(a.edit) : setFileAsk(true)
          }
        >
          {absentWords(a.kind)}
        </Button>
      ))}
    </div>
  );
}

export function hasOutlineReview(session: Session, edits: PieceEdit[] = []) {
  return reviewRows(session, edits).length > 0;
}

type LocationListProps = {
  rows: ReviewRow[];
  selected?: Target;
  onSelect: (target: Target) => void;
};

// Stage 2 item 5: no «Awaiting reconstruction» section — nothing reconstructs a size on its own
// any more; a size with no outline is a row of the one queue, with its answers.
function IssueButtons({ rows, selected, onSelect }: LocationListProps) {
  return <LocationList rows={rows} selected={selected} onSelect={onSelect} />;
}

function LocationList({ rows, selected, onSelect }: LocationListProps) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected?.seed, selected?.rank, selected?.issue]);
  return (
    <ul ref={list} aria-label='Outline review queue' className='divide-y divide-hairline'>
      {rows.map(({ family, candidate, label, locations, reason, remarks, issues }) => {
        const seed = family.seed;
        const rank = candidate?.rank;
        const targets = locations.length ? locations : [undefined];
        return (
          <li
            key={keyOf(seed, rank)}
            data-review-seed={seed}
            data-review-rank={rank}
            data-review-label={label}
            data-shared-outline={candidate ? undefined : seed}
            className='py-1'
          >
            {targets.map((location, i) => {
              const issue = location?.issue;
              const active =
                selected?.seed === seed &&
                selected.rank === rank &&
                (selected.issue === issue ||
                  (selected.issue !== undefined && location?.indices.includes(selected.issue)));
              // a place on the corner base whose kind the size's own check does not name: the
              // row says the size's worst remark instead (b9 (c): «corner overshoot» over four
              // missed corners and a step was the base's word, not the size's)
              const own =
                location &&
                remarks.length &&
                !remarks.some((f) => f.kind === issues[location.issue]?.kind)
                  ? worstWords(remarks)
                  : null;
              const problem = location
                ? `${own ?? location.label}${locations.length > 1 ? ` · location ${i + 1}/${locations.length}` : ''}`
                : reason;
              return (
                <Button
                  key={i}
                  variant={active ? 'main' : 'simpleReverse'}
                  className='flex h-auto w-full flex-col items-start gap-0.5 whitespace-normal px-2 py-1.5 text-left'
                  aria-current={active || undefined}
                  aria-label={`${label} · ${problem}`}
                  data-review-issue={issue}
                  onClick={() => onSelect({ seed, rank, issue })}
                >
                  <span>{label}</span>
                  <span className='text-micro'>{problem}</span>
                </Button>
              );
            })}
          </li>
        );
      })}
    </ul>
  );
}

export function PiecesOutlineQueue({ api }: { api: ImportSessionApi }) {
  const rows = useMemo(
    () => reviewRows(api.session, api.inputs.edits),
    [api.session, api.inputs.edits],
  );
  if (!rows.length) return null;
  return (
    <div>
      <Button onClick={() => void api.dispatch({ type: 'review-outlines' })}>
        Open outline details
      </Button>
      <div className='mt-1 max-h-56 overflow-y-auto'>
        <IssueButtons
          rows={rows}
          onSelect={(target) => void api.dispatch({ type: 'review-outlines', target })}
        />
      </div>
    </div>
  );
}

function ReviewWithoutBase({
  api,
  row,
  candidate: c,
  issue,
}: {
  api: ImportSessionApi;
  row: ReviewRow;
  candidate: PieceCandidate;
  issue?: number;
}) {
  const sizeLayers = useMemo(
    () => outlineSizeLayers(api.session, c.seed, c.rank),
    [api.session, c.seed, c.rank],
  );
  const fault = issue === undefined ? undefined : row.issues[issue];
  const at = fault?.at;
  const seed = row.seed;
  const base = c.operatorSection ?? c.cornerBase;
  const before = base?.points ?? c.outer;
  const editIndex = api.inputs.edits.findLastIndex(
    (e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank,
  );
  const reference = outlineReference(c, row.family, api.session.sizes?.run);
  // owner, 7 Dec («зачем это»): on a HELD size the blue «possible size strokes» read as the program
  // proposing something, though the size is read and nothing is offered — they show only once the
  // operator opened the size to build it from its strokes (stretch-open); open sizes keep them
  const held = c.outcome === 'closed' && (c.guard ?? c.cornerBase?.guard)?.status === 'held';
  const fragments = held && !heldOpened(c, api.inputs.edits) ? undefined : c.printedFragments;
  const context =
    (reference ? bboxOf(reference.points) : undefined) ??
    (c.outer.length ? c.bbox : undefined) ??
    seed?.face?.box ??
    row.family.printedSearchBox ??
    (fragments?.length ? bboxOf(fragments.flat()) : undefined) ??
    (seed ? { minX: seed.at.x, maxX: seed.at.x, minY: seed.at.y, maxY: seed.at.y } : undefined);
  const reason = c.gradeDetail || (c.outcome === 'leak' ? leakReason(c) : row.reason);
  return (
    <div className='grid gap-2'>
      <p>{reason}</p>
      {base ? (
        <p>No specific point was identified for editing.</p>
      ) : (
        // stage 2 item 5: not a dead end — what the operator can do with a size that has no
        // outline to edit here
        <div className='grid gap-1'>
          <p>
            {c.outer.length > 0
              ? 'This outline cannot be edited here: close it on the pieces step (draw stretch, use line, try another spot), or say the size is not here (in the panel header).'
              : 'This size has no outline yet: close it on the pieces step (draw stretch, use line, try another spot), or say the size is not here (in the panel header).'}
          </p>
          <div>
            <BackLink
              disabled={!!api.session.busy}
              onClick={() => void api.dispatch({ type: 'back', to: 'pieces' })}
            >
              close it on the pieces step
            </BackLink>
          </div>
        </div>
      )}
      {reference && <p>{reference.description}</p>}
      {!reference && !at && context && <p>The sheet is centered on the piece region.</p>}
      {/* the accept button lives only on a closed outline; say why it is missing here */}
      <p role='note'>
        {c.gradeHint?.pred.length
          ? 'Accept current outline is not available: this size has no closed outline yet. The grade estimate is a guide for tracing, not an outline that can be saved.'
          : 'Accept current outline is not available: this size has no closed outline yet.'}
      </p>
      {!!api.session.sheet && (
        <OutlineCanvas
          sheet={api.session.sheet}
          renderPage={api.outlinePage}
          sizeLayers={sizeLayers}
          before={before}
          beforeClosed={!!base || c.outcome === 'closed'}
          issue={at}
          issueLabel={fault && guardLabels[fault.kind]}
          after={reference?.points}
          afterClosed={!!reference}
          referenceLabel={reference?.name}
          printedFragments={fragments}
          startWithSource={!before.length && !reference && !sizeLayers && !fragments?.length}
          context={context}
        />
      )}
      {row.savedEdit && (
        <Button
          disabled={!!api.session.busy}
          onClick={() =>
            void api.dispatch({
              type: 'piece-edits',
              edits: api.inputs.edits.filter((_, i) => i !== editIndex),
            })
          }
        >
          {c.operatorSection ? 'Undo saved edit' : 'Remove outdated corner choice'}
        </Button>
      )}
    </div>
  );
}

export function OutlineDetails({
  api,
  target,
  onClose,
}: {
  api: ImportSessionApi;
  target?: Target;
  onClose?: () => void;
}) {
  const rows = useMemo(
    () => reviewRows(api.session, api.inputs.edits),
    [api.session, api.inputs.edits],
  );
  const sideRef = useRef<HTMLDivElement>(null);
  const entry = target ?? api.session.outlineReviewTarget;
  const memory = useQuizSlot('outline-review-selection', () => ({
    entry,
    selected: entry as Target | null | undefined,
  }));
  if (entry !== memory.entry) {
    memory.entry = entry;
    memory.selected = entry;
  }
  const [, render] = useState(0);
  const select = (value: Target | null) => {
    memory.selected = value;
    render((n) => n + 1);
  };
  const wanted = memory.selected;
  const row =
    wanted === null
      ? undefined
      : rows.find((r) => r.family.seed === wanted?.seed && r.candidate?.rank === wanted?.rank) ??
        rows.find((r) => r.family.seed === wanted?.seed) ??
        rows.find((r) => !r.savedEdit) ??
        rows[0];
  const c = row?.candidate;
  const issue = row?.issues.length
    ? Math.min(Math.max(wanted?.issue ?? 0, 0), row.issues.length - 1)
    : undefined;
  const selected = row && { seed: row.family.seed, rank: c?.rank, issue };
  const shared = row?.family.sharedOutline;
  const fault = issue === undefined ? undefined : row?.issues[issue];
  const editorKey =
    c &&
    [
      keyOf(c.seed, c.rank),
      issue,
      fault?.at.x,
      fault?.at.y,
      c.operatorCorner ? 'confirmed' : c.operatorSection ? 'section' : 'base',
      api.inputs.edits.filter((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)
        .length,
    ].join('/');
  return (
    <SplitStage
      canvas={
        <Panel
          title={row?.label ?? 'Outline details'}
          className='h-full'
          aside={c && !shared && <AbsentActions api={api} candidate={c} />}
        >
          {row && shared ? (
            <SharedOutlineReviewForm
              key={shared.key}
              api={api}
              family={row.family}
              review={shared}
            />
          ) : row && c && selected ? (
            c.operatorCorner || ((c.cornerBase || c.operatorSection) && row.issues.length) ? (
              <CornerReview
                key={editorKey}
                api={api}
                candidate={c}
                initialIssue={issue}
                relatedIssues={
                  row.locations.find((l) => issue !== undefined && l.indices.includes(issue))
                    ?.indices
                }
                onLeave={() => {
                  select(null);
                  sideRef.current
                    ?.querySelector<HTMLButtonElement>('[aria-current="true"]')
                    ?.focus();
                }}
              />
            ) : (
              <ReviewWithoutBase
                key={`${keyOf(c.seed, c.rank)}/${issue}`}
                api={api}
                row={row}
                candidate={c}
                issue={issue}
              />
            )
          ) : (
            <p role='status'>
              {rows.length ? 'Select an outline to review.' : 'No outlines awaiting review.'}
            </p>
          )}
        </Panel>
      }
      side={
        <Panel
          title='Outline details'
          aside={onClose && <Button onClick={onClose}>Back to details</Button>}
        >
          <Text size='micro' variant='label'>
            {rows.length} review {rows.length === 1 ? 'entry' : 'entries'}
          </Text>
          <div ref={sideRef}>
            <IssueButtons rows={rows} selected={selected} onSelect={select} />
          </div>
        </Panel>
      }
    />
  );
}

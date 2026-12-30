import { useEffect, useRef, useState } from 'react';
import { Accordion, Button, Select, ViewSwitch } from 'ui';
import type { PieceGrading, GradeEditPreview } from './operations';
import {
  reviewRuleRevision,
  pendingAssignments,
  toggleAssignment,
  previewRevision,
  type RevisionChoices,
  type RevisionReview,
} from './revision';
import type { ShirtPoint } from '../fixture';
import { strip } from './panels';
import { MarkComparison } from './mark-comparison';
import { SupplierRuleChanges } from './rule-comparison-view';
import { ContourIntake } from './contour-intake';
import type { ContourSet } from './contour-files';
import { reviewContourSet } from './contour-review';
import { pieceTitle } from './seam-board';

type Version = 'previous' | 'local' | 'incoming';
export type RevisionSession = {
  dxf?: boolean;
  contours?: ContourSet;
  inspect?: string;
  markSize?: string;
  assignmentIndex?: number;
  model: PieceGrading;
  review?: RevisionReview;
  choices: RevisionChoices;
  selected: number;
  version: Version;
  confirm?: GradeEditPreview;
};
const versions = [
  { value: 'previous', label: 'BEFORE' },
  { value: 'local', label: 'LOCAL' },
  { value: 'incoming', label: 'FILE' },
] as const;
function mm(p: ShirtPoint, origin?: ShirtPoint) {
  if (!origin) return p.x.toFixed(2) + ', ' + p.y.toFixed(2);
  const dx = Number((p.x - origin.x).toFixed(3)),
    dy = Number((p.y - origin.y).toFixed(3));
  return (
    [
      dx && (dx > 0 ? '→ ' : '← ') + Math.abs(dx).toFixed(2),
      dy && (dy > 0 ? '↑ ' : '↓ ') + Math.abs(dy).toFixed(2),
    ]
      .filter(Boolean)
      .join('  ') + (dx || dy ? ' mm' : '0 mm')
  );
}
export function revisionDetails(session: RevisionSession) {
  const { review, choices, selected, version, model, confirm } = session;
  const items =
    review?.rows.flatMap((row) =>
      row.changes.filter((c) => c.kind !== 'same').map((change) => ({ row, change })),
    ) ?? [];
  const unresolved = items.filter(
    ({ row, change }) => change.kind === 'conflict' && !choices.get(row.size)?.has(change.index),
  );
  const pending = pendingAssignments(review);
  const assignment = confirm
    ? undefined
    : session.assignmentIndex !== undefined
      ? review?.assignments?.[session.assignmentIndex]
      : pending[0] ?? (!review?.rows.length ? review?.assignments?.[0] : undefined);
  const item = assignment ? undefined : items[selected];
  const row = assignment
    ? undefined
    : item?.row ?? review?.rows.find((r) => r.size === session.inspect) ?? review?.rows[0];
  const anchor =
    assignment?.point ??
    (item && [...item.row.indices].find(([, i]) => i === item.change.index)?.[0]);
  const outline = row && (version === 'incoming' ? row.revision.outline : row[version]);
  const preview: GradeEditPreview | undefined =
    confirm ??
    (row && outline
      ? {
          model: review?.model ?? model,
          changes: new Map([[row.size, outline]]),
          targets: [row.size],
          pieces: [model.sheet.pieceId],
          pointId: anchor ?? '',
        }
      : undefined);
  return { items, unresolved, item, anchor, preview, row, assignment, pending };
}

export function SupplierRuleReview({
  project = false,
  session,
  update,
}: {
  project?: boolean;
  session: RevisionSession;
  update: (s: RevisionSession) => void;
}) {
  const [xy, setXY] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { model, review, choices, version, selected, confirm } = session;
  const { items, unresolved, item, row, assignment, pending } = revisionDetails(session);
  async function load(files: File[]) {
    setError('');
    try {
      const file = files.find((f) => /\.dxf$/i.test(f.name)),
        rul = files.find((f) => /\.rul$/i.test(f.name));
      if (!file || !rul || files.length !== 2) throw new Error('Choose one DXF and its RUL file.');
      setBusy(true);
      const review = await reviewRuleRevision(model, file, rul);
      if (!mounted.current) return;
      const next = {
        ...session,
        review,
        selected: 0,
        version: 'incoming' as const,
        choices: new Map(),
      };
      const { items, unresolved } = revisionDetails(next);
      update({ ...next, selected: Math.max(0, items.indexOf(unresolved[0])) });
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  function choose(v: Version) {
    if (!item) return;
    const { row, change } = item;
    const next = new Map(choices);
    next.set(row.size, new Map(next.get(row.size)).set(change.index, v));
    setError('');
    update({ ...session, choices: next, version: v });
  }
  const picked = item && choices.get(item.row.size)?.get(item.change.index);
  const applied =
    picked ??
    (item?.change.kind === 'incoming'
      ? 'incoming'
      : item?.change.kind === 'local'
        ? 'local'
        : undefined);
  if (session.markSize && review?.markDrawings?.length)
    return (
      <MarkComparison
        project={project}
        drawings={review.markDrawings}
        initial={session.markSize}
        back={() => update({ ...session, markSize: undefined })}
      />
    );
  return (
    <>
      {!(project && assignment) && (
        <div
          className={project ? 'flex flex-wrap gap-3 px-2 items-center' : strip}
          aria-busy={busy}
        >
          <strong>{session.dxf ? 'DXF SIZES' : 'RULE UPDATE'}</strong>
          <span>{pieceTitle(model.fixture, model.sheet.pieceId)}</span>
          {assignment ? (
            <span>Base · {model.sheet.projectSize ?? model.sheet.base}</span>
          ) : (
            item && !xy && <span>Change from previous file</span>
          )}
          {!assignment && !!unresolved.length && <span>{unresolved.length} unresolved</span>}
        </div>
      )}
      {!review && session.dxf && (
        <ContourIntake project={project} session={session} update={update} />
      )}
      {!review && !session.dxf && (
        <div className='p-2'>
          <p className='mb-2'>
            Compare this piece with a new DXF + RUL pair. Only matching graded cuts can change.
            Marks and original files stay in the project.
          </p>
          <input
            hidden
            ref={input}
            type='file'
            multiple
            accept='.dxf,.rul'
            aria-label='Supplier DXF and RUL'
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) void load(files);
            }}
          />
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? 'READING…' : 'CHOOSE DXF + RUL'}
          </Button>
        </div>
      )}
      {review && (
        <div className='min-w-0 px-2 pb-2'>
          {!assignment && <div className='break-words text-labelColor'>{review.name}</div>}
          {assignment && review.assignments && (
            <div
              className={
                project
                  ? 'flex flex-wrap items-center gap-x-6 gap-y-2 py-2 text-control'
                  : 'grid gap-2 py-2 text-control'
              }
              role='group'
              aria-label='Supplier rule assignment'
            >
              <div className='grid gap-2'>
                <strong>
                  {assignment.movements.length
                    ? assignment.movements
                        .map(
                          ({ size, mm, direction }) =>
                            size +
                            ' · ' +
                            (mm < 0.001 ? '<0.001' : Number(mm.toFixed(3))) +
                            ' mm' +
                            (direction ? ' ' + direction : ''),
                        )
                        .join(' · ')
                    : 'Same position in checked sizes.'}
                </strong>
                <div className='flex items-center flex-wrap gap-x-3 gap-y-1'>
                  {review.assignments.length > 1 ? (
                    <Select
                      native
                      className='w-auto min-h-11'
                      aria-label='Highlighted point'
                      value={String(review.assignments.indexOf(assignment))}
                      onChange={(e) =>
                        update({ ...session, assignmentIndex: Number(e.target.value) })
                      }
                    >
                      {review.assignments.map((a, i) => (
                        <option key={a.point} value={i}>
                          {a.point}
                          {review.confirmed?.has(a) ? ' ✓' : ''}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <strong>{assignment.point}</strong>
                  )}
                  <span className='text-labelColor'>Original #{assignment.original}</span>
                  {assignment.previous.map(({ size, rule }) => (
                    <span key={size}>
                      Last {size} #{rule}
                    </span>
                  ))}
                  <strong className='text-highlightColor'>File #{assignment.incoming}</strong>
                </div>
              </div>
              {!!review.rows.length && (
                <div className='flex items-center flex-wrap gap-2'>
                  <Button
                    type='button'
                    className='min-h-11'
                    size='xs'
                    variant={review.confirmed?.has(assignment) ? 'secondary' : 'main'}
                    onClick={() =>
                      update({
                        ...session,
                        review: toggleAssignment(review, assignment),
                        assignmentIndex: undefined,
                      })
                    }
                  >
                    {review.confirmed?.has(assignment) ? 'Undo match' : 'Match highlighted point'}
                  </Button>
                  {pending.length ? (
                    !project && pending.length > 1 && <span>{pending.length} to match</span>
                  ) : (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      className='min-h-11'
                      onClick={() => update({ ...session, assignmentIndex: undefined })}
                    >
                      Back to cuts
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {session.dxf && !!review.rows.length && (
            <>
              <p>
                {review.added?.length} new sizes · {review.restored} point matches
              </p>
              <p>Order · {review.model.sheet.sizes.join(' → ')}</p>
              <div className='flex flex-wrap gap-1 py-1'>
                {review.rows.map((r) => (
                  <Button
                    type='button'
                    key={r.size}
                    size='xs'
                    variant={row === r ? 'main' : 'secondary'}
                    onClick={() =>
                      update({
                        ...session,
                        selected: items.findIndex((i) => i.row === r),
                        inspect: r.size,
                      })
                    }
                  >
                    {r.size}
                  </Button>
                ))}
              </div>
              {row && (
                <div>
                  {row.size} · {row.local.length} vertices · {row.indices.size} linked points
                </div>
              )}
            </>
          )}
          {assignment ? null : confirm ? (
            <>
              <p className='py-2'>
                Matching cuts ·{' '}
                {[...(review.added ?? []), ...confirm.targets].join(', ') || 'No geometry changes'}
              </p>
              <p>{review.rows.length} reviewed sizes · local choices retained</p>
              {confirm.others?.map((o) => (
                <div key={o.model.sheet.pieceId}>
                  {o.model.sheet.pieceId} · {o.targets.join(', ')}
                </div>
              ))}
              {confirm.dependencies?.locals.map((d) => (
                <div key={JSON.stringify(d)}>
                  Local exception · {d.pieceId} / {d.point} / {d.size}
                </div>
              ))}
            </>
          ) : item ? (
            <>
              {item.row.revision.fit && (
                <p>
                  Fit · {item.row.revision.fit.vertices} → {item.row.local.length} vertices · max{' '}
                  {item.row.revision.fit.mm.toFixed(4)} mm at file V{item.row.revision.fit.peak + 1}
                </p>
              )}
              <div className='flex flex-wrap gap-1 items-center py-1'>
                <Select
                  native
                  className='w-auto max-w-full'
                  aria-label='Changed point'
                  value={String(selected)}
                  onChange={(e) => update({ ...session, selected: Number(e.target.value) })}
                >
                  {items.map(({ row, change }, i) => (
                    <option key={i} value={i}>
                      {row.size} ·{' '}
                      {[...row.indices].find(([, n]) => n === change.index)?.[0] ??
                        'V' + (change.index + 1)}{' '}
                      · {change.kind === 'conflict' ? 'both' : change.kind}
                    </option>
                  ))}
                </Select>
                {unresolved.length > 0 && (
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() =>
                      update({
                        ...session,
                        selected: items.indexOf(
                          unresolved.find((i) => items.indexOf(i) > selected) ?? unresolved[0],
                        ),
                      })
                    }
                  >
                    NEXT CONFLICT
                  </Button>
                )}
                <span className='mx-2 text-labelColor'>
                  Largest change · {item.row.max.toFixed(2)} mm at{' '}
                  {[...item.row.indices].find(([, index]) => index === item.row.peak)?.[0] ??
                    'V' + (item.row.peak + 1)}
                </span>
                <Button
                  type='button'
                  size='xs'
                  variant={xy ? 'main' : 'secondary'}
                  aria-pressed={xy}
                  onClick={() => setXY(!xy)}
                >
                  X/Y mm
                </Button>
                <div className='flex items-center gap-1' role='group' aria-label='Compare outlines'>
                  Show
                  <ViewSwitch
                    label='Show on pattern'
                    value={version}
                    options={[...versions]}
                    onChange={(v) => update({ ...session, version: v })}
                  />
                </div>
              </div>
              <div
                className='grade-revision-options grid gap-1'
                role='group'
                aria-label='Resolve point'
              >
                {versions.map(({ value: v, label }) => (
                  <Button
                    type='button'
                    key={v}
                    size='xs'
                    variant={applied === v ? 'main' : 'secondary'}
                    aria-pressed={applied === v}
                    onClick={() => choose(v)}
                  >
                    {label} ·{' '}
                    {mm(
                      v === 'previous'
                        ? item.change.before
                        : v === 'local'
                          ? item.change.current
                          : item.change.next,
                      xy ? undefined : item.change.before,
                    )}
                  </Button>
                ))}
              </div>
              <p className='pt-1'>
                {picked
                  ? 'Use ' + picked
                  : item.change.kind === 'conflict'
                    ? 'Choose a version.'
                    : 'Use ' + item.change.kind + ' by default.'}
              </p>
            </>
          ) : (
            <p className='py-2'>
              {review.rows.length
                ? session.dxf
                  ? 'Check each cut on the desk before applying.'
                  : 'Changes already match the project.'
                : review.fileMarks?.length || review.ruleChanges?.length
                  ? 'No cut updates.'
                  : 'No matching updates.'}
            </p>
          )}
          {!assignment && !confirm && !!review.assignments?.length && (
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className='min-h-11'
              onClick={() => update({ ...session, assignmentIndex: 0 })}
            >
              Matched points · {review.assignments.length}
            </Button>
          )}
          {!project && review.ruleChanges && (
            <SupplierRuleChanges changes={review.ruleChanges} open={!review.rows.length} />
          )}
          {!!review.fileMarks?.length && (
            <Accordion
              title={session.dxf ? 'File marks · not imported' : 'Marks differ · not applied'}
              meta={review.fileMarks.length}
              defaultOpen={!review.rows.length}
            >
              {!session.dxf && (
                <p className='text-labelColor'>
                  Compared with the original drawing. Project marks stay in place.
                </p>
              )}
              <ul className='py-1'>
                {review.fileMarks.map(({ size, details }) => (
                  <li className='flex gap-3 py-1 items-center' key={size}>
                    <strong className='min-w-8'>{size}</strong>
                    <span>{details.join(' · ')}</span>
                    {review.markDrawings?.some((d) => d.size === size) && (
                      <Button
                        className='ml-auto'
                        variant='secondary'
                        size='sm'
                        aria-label={'Compare marks ' + size}
                        onClick={() => update({ ...session, markSize: size })}
                      >
                        Compare
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Accordion>
          )}
          {review.issues.map(({ size, reason }, i) => (
            <p key={i} className='pt-1'>
              {size} · {reason}
            </p>
          ))}
        </div>
      )}
      {error && (
        <div className='px-2 text-error' role='alert'>
          {error}
        </div>
      )}
    </>
  );
}

export function RevisionActions({
  session,
  update,
  cancel,
  apply,
  busy,
  run,
}: {
  session: RevisionSession;
  update: (s: RevisionSession) => void;
  cancel: () => void;
  apply: () => void;
  busy: boolean;
  run: (action: () => void) => void;
}) {
  const { review, confirm, choices } = session;
  const { unresolved, pending } = revisionDetails(session);
  return (
    <div className={strip}>
      <Button type='button' size='xs' variant='secondary' onClick={cancel}>
        CANCEL
      </Button>
      {session.contours && !review && (
        <Button
          type='button'
          size='xs'
          onClick={() =>
            run(() => {
              const review = reviewContourSet(session.model, session.contours!);
              const next = {
                ...session,
                review,
                selected: 0,
                version: 'incoming' as const,
                choices: new Map(),
              };
              const { items, unresolved } = revisionDetails(next);
              update({ ...next, selected: Math.max(0, items.indexOf(unresolved[0])) });
            })
          }
        >
          CHECK CUTS
        </Button>
      )}
      {review && !confirm && session.contours && (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          onClick={() => update({ ...session, review: undefined, inspect: undefined })}
        >
          FILES
        </Button>
      )}
      {confirm && (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          onClick={() => update({ ...session, confirm: undefined })}
        >
          BACK
        </Button>
      )}
      {!!review?.rows.length && (
        <Button
          type='button'
          size='xs'
          disabled={busy || !!unresolved.length || !!pending.length}
          onClick={() =>
            run(() => {
              if (confirm) apply();
              else update({ ...session, confirm: previewRevision(review, choices) });
            })
          }
        >
          {confirm ? 'APPLY UPDATE' : 'PREVIEW UPDATE'}
        </Button>
      )}
      <span>{confirm ? 'Review the combined result' : 'Cut rules only · marks unchanged'}</span>
    </div>
  );
}

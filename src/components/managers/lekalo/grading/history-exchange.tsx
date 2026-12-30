import { useMemo, useRef, useState } from 'react';
import { Button, Close, ConfirmationModal, Toolbar, Text, Select } from 'ui';
import { bboxOf } from 'lib/grade-map/geom';
import { useScreenFileDrop } from 'lib/file-drop';
import type { ShirtFixture } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { readPieceGrading, type GradeEditPreview } from './operations';
import { SupplierRuleChanges } from './rule-comparison-view';
import type { RuleDifference } from './rule-comparison';
import {
  sourceRuleChanges,
  compareRuleSource,
  planRevisions,
  readRuleSource,
  pendingAssignments,
  revisionMovement,
} from './revision';
import { assignContourSources, readCutSources } from './contour-files';
import { reviewContourSet } from './contour-review';
import { revisionDetails, SupplierRuleReview, type RevisionSession } from './revision-panel';
import { PiecePreview, preparePreview } from './piece-preview';
import { gradeArtwork } from './layers';
import { markOverlay } from './marks';
import { gradedSewing } from './allowance-rule';
import { gradeScene } from './view';
import { gradeHardware, pieceFasteners, withHardware } from './hardware';
import { line } from './artwork';
import { pieceTitle } from './seam-board';

type Entry = { id: string; session?: RevisionSession; issue?: string; include?: boolean };
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
function ready(session: RevisionSession): Entry {
  const { items, unresolved } = revisionDetails(session);
  return {
    id: session.model.sheet.pieceId,
    session: { ...session, selected: Math.max(0, items.indexOf(unresolved[0])) },
    include: !!session.review?.rows.length,
  };
}
function catalogue(fixture: ShirtFixture, workspace: WorkspacePatternGeometry): Entry[] {
  return fixture.pieces.map(({ pieceId: id }) => {
    try {
      return ready({
        model: readPieceGrading(fixture, workspace, id),
        choices: new Map(),
        version: 'incoming',
        selected: 0,
      });
    } catch (e) {
      return { id, issue: reason(e) };
    }
  });
}
async function inspect(entries: Entry[], files: File[], base: string, fixture: ShirtFixture) {
  const rul = files.filter((f) => /\.rul$/i.test(f.name));
  const dxf = files.filter((f) => /\.dxf$/i.test(f.name));
  if (
    dxf.length + rul.length !== files.length ||
    !dxf.length ||
    (rul.length && (rul.length !== 1 || dxf.length !== 1))
  )
    throw new Error('Choose a DXF + RUL pair, or one or more DXF files.');
  const source = rul.length ? await readRuleSource(dxf[0], rul[0], base) : undefined;
  const table = source ? sourceRuleChanges(fixture, source.incoming) : [];
  const cuts = source ? undefined : await readCutSources(dxf);
  const incoming = new Set(
    source?.incoming.pieces.map((p) => p.pieceId) ??
      cuts?.flatMap((f) => f.pieces.map((p) => p.identity)),
  );
  const result = entries.map((entry): Entry => {
    const { session, id } = entry;
    incoming.delete(id);
    if (!session) return entry;
    const { model } = session;
    try {
      if (source) return ready({ ...session, review: compareRuleSource(model, source, table) });
      const contours = assignContourSources(model, cuts!);
      const draft = { ...session, dxf: true, contours };
      if (!contours.files.some((f) => f.cuts.some((c) => c.use)))
        return { id, session: draft, issue: 'Match cut' };
      try {
        return ready({ ...draft, review: reviewContourSet(model, contours) });
      } catch (e) {
        return { id, session: draft, issue: reason(e) };
      }
    } catch (e) {
      return { id, session, issue: reason(e) };
    }
  });
  return { result, table, extra: [...incoming].join(', ') };
}
function Silhouette({ session }: { session?: RevisionSession }) {
  if (!session) return null;
  const cut = session.model.rings.get(session.model.sheet.base)!.outline;
  const b = bboxOf(cut);
  const w = b.maxX - b.minX,
    h = b.maxY - b.minY,
    p = Math.max(w, h) * 0.08;
  return (
    <svg
      className='size-8'
      aria-hidden='true'
      viewBox={[b.minX - p, -b.maxY - p, w + 2 * p, h + 2 * p].join(' ')}
    >
      <polygon
        points={line(cut)}
        fill='currentColor'
        fillOpacity={0.04}
        stroke='currentColor'
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

function Pattern({ session, edit }: { session: RevisionSession; edit?: GradeEditPreview }) {
  const { preview, row, item, assignment } = revisionDetails(session);
  const model = edit?.model ?? preview?.model ?? session.model;
  const { sheet, fixture } = model;
  const id = sheet.pieceId;
  const [zoom, setZoom] = useState(false);
  const [focus, setFocus] = useState('');
  const sizes = edit
    ? [...new Set([...(session.review?.rows.map((r) => r.size) ?? []), ...edit.targets])]
    : [...model.rings.keys()];
  const size =
    (!edit && assignment && (sheet.projectSize ?? sheet.base)) ||
    (!edit && row?.size) ||
    (sizes.includes(focus) ? focus : edit ? row?.size ?? sizes[0] : sheet.base);
  const prior = model.rings.get(size)?.outline;
  const delta = edit ?? preview;
  const cut = delta?.changes.get(size) ?? prior;
  if (!cut) return null;
  const changed =
    (!edit && assignment && { ...assignment, current: cut[assignment.index] }) ||
    (row?.size === size && item?.change);
  const box = bboxOf([
    ...cut,
    ...(prior ?? []),
    ...(row?.previous ?? []),
    ...(row?.revision.outline ?? []),
  ]);
  const span = Math.max(1, box.maxX - box.minX, box.maxY - box.minY);
  const point = changed && cut[changed.index];
  const local = changed ? prior?.[changed.index] : undefined;
  // The chosen resolution can differ from the supplier's incoming point.
  // Compare the actual preview to this size's current cut.
  const movement = point && local ? revisionMovement(local, point) : undefined;
  const centre = zoom && point;
  const side = centre
    ? Math.min(span * 1.14, movement ? Math.max(4, 10 * movement.mm) : 30)
    : span * 1.14;
  const x = centre ? (centre.x + (local ?? centre).x) / 2 : (box.minX + box.maxX) / 2;
  const y = centre ? (centre.y + (local ?? centre).y) / 2 : (box.minY + box.maxY) / 2;
  const art = gradeArtwork(fixture, id, sheet.projectSize ?? sheet.base);
  const allowance = sheet.rows.find((r) => r.size === size)?.allowance;
  let warning = '';
  if (allowance && delta?.changes.has(size)) {
    try {
      art.set(size, { ...art.get(size), sewing: gradedSewing(allowance, cut) });
    } catch (e) {
      warning = reason(e);
      art.set(size, { ...art.get(size), sewing: undefined });
    }
  }
  const overlay = markOverlay(gradeScene(model, undefined, delta), art);
  const hardware = gradeHardware(model, fixture, pieceFasteners(fixture, id));
  const drawing = preparePreview(id, cut, withHardware(overlay.artwork, hardware.glyphs).get(size));
  return (
    <div className='flex flex-col min-h-0 flex-1 p-2'>
      <div className='flex items-center justify-center gap-x-3 gap-y-1 flex-wrap pb-1 text-control'>
        {centre && (
          <svg
            role='img'
            aria-label={'Point on ' + pieceTitle(fixture, id)}
            className='h-14 w-20 shrink-0'
            viewBox={[
              box.minX - span * 0.08,
              -box.maxY - span * 0.08,
              box.maxX - box.minX + span * 0.16,
              box.maxY - box.minY + span * 0.16,
            ].join(' ')}
          >
            <polygon
              points={line(cut)}
              fill='none'
              stroke='currentColor'
              vectorEffect='non-scaling-stroke'
            />
            <circle
              data-revision-location=''
              cx={centre.x}
              cy={-centre.y}
              r={span * 0.052}
              className='fill-highlightColor stroke-bgColor'
              vectorEffect='non-scaling-stroke'
            />
          </svg>
        )}
        <strong className='text-control'>{pieceTitle(fixture, id)}</strong>
        {((!row && !assignment) || edit) && sizes.length > 1 ? (
          <Select
            native
            className='w-auto'
            aria-label='Inspect size'
            value={size}
            onChange={(e) => setFocus(e.target.value)}
          >
            {sizes.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        ) : assignment && !edit ? (
          'Base · ' + size
        ) : (
          size
        )}
        {delta && (
          <span className='inline-flex items-center gap-1 text-highlightColor'>
            <span aria-hidden='true' className='w-5 border-t border-current' />
            {edit
              ? 'Preview'
              : session.version === 'incoming'
                ? 'File'
                : session.version === 'previous'
                  ? 'Before'
                  : 'Local'}
          </span>
        )}
        {movement && (
          <strong data-revision-distance='' className='text-control'>
            {movement.mm < 0.001 ? '<0.001' : Number(movement.mm.toFixed(3))} mm
            {movement.direction && ' ' + movement.direction}
          </strong>
        )}
        {prior && cut !== prior && (
          <span className='inline-flex items-center gap-1 text-labelColor'>
            <span aria-hidden='true' className='w-5 border-t border-dashed border-current' />
            Current cut
          </span>
        )}
        {changed && (
          <Button size='xs' variant='secondary' aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
            {zoom ? 'Whole piece' : 'Zoom to point'}
          </Button>
        )}
      </div>
      <div className='relative min-h-0 flex-1'>
        <svg
          role='img'
          aria-label={pieceTitle(fixture, id) + ' · ' + size}
          className='absolute inset-0 size-full'
          viewBox={[x - side / 2, -y - side / 2, side, side].join(' ')}
        >
          <PiecePreview active drawing={drawing} />
          {prior && cut !== prior && (
            <polygon
              points={line(prior)}
              fill='none'
              stroke='currentColor'
              strokeDasharray='4 4'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {centre && movement && local && (
            <circle
              data-revision-local=''
              cx={local.x}
              cy={-local.y}
              r={side * 0.012}
              className='fill-bgColor stroke-textColor'
              strokeWidth='1.5'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {point && (
            <circle
              data-revision-point=''
              data-rule-point={!edit && assignment ? assignment.point : undefined}
              cx={point.x}
              cy={-point.y}
              r={side * 0.012}
              className='fill-highlightColor stroke-bgColor'
              strokeWidth='2'
              vectorEffect='non-scaling-stroke'
            />
          )}
        </svg>
      </div>
      {warning && <p role='alert'>{warning}</p>}
      {session.dxf && session.review?.added?.includes(size) && (
        <p className='text-center text-labelColor'>
          New cut only · file marks and sewing lines are not imported
        </p>
      )}
      {(overlay.errors.size > 0 || hardware.errors.length > 0) && (
        <p role='alert'>{[...overlay.errors.values(), ...hardware.errors].join(' · ')}</p>
      )}
      {!delta && !assignment && (
        <div className='text-center text-labelColor'>
          {sheet.rows.find((r) => r.size === size)?.revision?.file ??
            (fixture.importedGrading?.has(id) ? 'Original DXF + RUL' : 'Project')}{' '}
          · {sheet.sizes.join(' / ')}
        </div>
      )}
    </div>
  );
}

export function HistoryExchange({
  fixture,
  workspace,
  onClose,
  onApply,
}: {
  fixture: ShirtFixture;
  workspace: WorkspacePatternGeometry;
  onClose: () => void;
  onApply: (next: WorkspacePatternGeometry) => void;
}) {
  const initial = useMemo(() => catalogue(fixture, workspace), [fixture, workspace]);
  const [entries, setEntries] = useState(initial);
  const [id, select] = useState(initial[0]?.id);
  const [plan, setPlan] = useState<ReturnType<typeof planRevisions>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ruleChanges, setRuleChanges] = useState<RuleDifference[]>([]);
  const [extra, setExtra] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const active = entries.find((e) => e.id === id);
  const session = active?.session;
  const chosen = entries.filter((e) => e.include);
  const conflicts = chosen.reduce((n, e) => n + revisionDetails(e.session!).unresolved.length, 0);
  const pending = chosen.reduce((n, e) => n + pendingAssignments(e.session?.review).length, 0);
  const skipped = entries.filter(
    (e) =>
      !!(
        e.issue ||
        e.session?.review?.issues.some((i) => i.reason !== 'Kept in project') ||
        (e.session?.contours && !e.session.review)
      ),
  ).length;
  const marks = entries.filter((e) => e.session?.review?.fileMarks?.length).length;
  const total = entries.filter((e) => e.session?.review?.rows.length).length;
  const base = fixture.projection.sizeToken;
  const stale = entries.some(
    (e) =>
      e.session && (e.session.model.fixture !== fixture || e.session.model.workspace !== workspace),
  );
  function patch(change: Partial<Entry>) {
    setError('');
    setEntries(entries.map((e) => (e.id === id ? { ...e, issue: undefined, ...change } : e)));
  }
  // A file dropped over the review belongs to this comparison. Never let the
  // workbench beneath the modal replace the project that owns the preview.
  useScreenFileDrop({
    enabled: true,
    label: 'Compare supplier files',
    onFiles: (files) => void load(files),
  });
  async function load(files: File[]) {
    if (busy) return;
    if (plan) {
      setError('Preview kept. Go back to compare another file.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { result, extra, table } = await inspect(initial, files, base, fixture);
      setRuleChanges(table);
      setEntries(result);
      setExtra(extra);
      select(
        (
          result.find((e) => e.include && pendingAssignments(e.session?.review).length) ||
          result.find((e) => e.include && revisionDetails(e.session!).unresolved.length) ||
          result.find((e) => e.include) ||
          result.find((e) => e.session?.review?.assignments?.length) ||
          result.find((e) => e.session?.contours) ||
          result[0]
        )?.id,
      );
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  function run(action: () => void) {
    setError('');
    try {
      action();
    } catch (e) {
      setError(reason(e));
    }
  }
  const preview = plan?.edits.find((e) => e.model.sheet.pieceId === id);
  const ordered = plan
    ? plan.edits.map((e) => entries.find((entry) => entry.id === e.model.sheet.pieceId)!)
    : entries;
  return (
    <ConfirmationModal
      open
      fullScreen
      hideHeader
      hideActions
      preventOutsideDismiss
      title='History & exchange'
      contentData={{ 'data-grade-review': 'history' }}
      onConfirm={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div className='flex h-full flex-col text-micro [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11 [@media(pointer:coarse)]:[&_input]:min-h-11'>
        <Toolbar layout='page' className='justify-start bg-pageBg px-stack'>
          <Text component='h1' size='small' className='font-semibold'>
            History &amp; exchange
          </Text>
          <span className='text-labelColor'>Base {base}</span>
          <input
            hidden
            ref={input}
            type='file'
            aria-label='Supplier files'
            multiple
            accept='.rul,.dxf'
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) void load(files);
            }}
          />
          {!plan && (
            <Button
              className='ml-auto'
              size='xs'
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {busy ? 'Reading…' : 'Compare files'}
            </Button>
          )}
          <Close
            type='button'
            className={plan ? 'ml-auto min-w-9 min-h-9' : 'min-w-9 min-h-9'}
            aria-label='Close history'
            onClick={onClose}
          />
        </Toolbar>
        {!plan && (
          <SupplierRuleChanges
            key={entries[0]?.session?.review?.name}
            changes={ruleChanges}
            open={!total}
          />
        )}
        <div className='flex min-h-0 flex-1 flex-col md:flex-row'>
          <div
            hidden={!!plan && ordered.length === 1 && !!preview}
            className='w-full max-h-36 overflow-auto border-b border-borderColor md:w-64 md:max-h-none md:shrink-0 md:border-b-0 md:border-r'
          >
            <div className='p-3 text-labelColor'>
              {plan ? 'Preview' : 'Pieces'} · {ordered.length}
            </div>
            {ordered.map((e) => {
              const s = e.session;
              const review = s?.review;
              const revisions =
                s?.model.sheet.rows.filter((r) => r.revision).map((r) => r.size) ?? [];
              const count = s && revisionDetails(s).unresolved.length;
              const status = plan
                ? e.include
                  ? 'Selected'
                  : 'Linked'
                : e.issue
                  ? 'Check'
                  : pendingAssignments(review).length
                    ? 'Match points'
                    : count
                      ? count + ' unresolved'
                      : review
                        ? review.rows.length
                          ? review.rows.map((r) => r.size).join(', ')
                          : review.issues.length
                            ? 'Check'
                            : review.assignments?.length
                              ? 'Rules differ'
                              : review.fileMarks?.length
                                ? s?.dxf
                                  ? 'File marks'
                                  : 'Marks differ'
                                : ruleChanges.length
                                  ? 'Cut unchanged'
                                  : 'No changes'
                        : s?.contours
                          ? 'Match cuts'
                          : revisions.length
                            ? 'Updated · ' + revisions.join(', ')
                            : s?.model.sheet.sizes.length + ' sizes';
              return (
                <div key={e.id} className='border-t border-borderColor'>
                  <Button
                    size='xs'
                    variant={id === e.id ? 'main' : 'simpleReverse'}
                    className='flex w-full min-h-11 h-auto items-center gap-2 text-left whitespace-normal normal-case'
                    aria-pressed={id === e.id}
                    onClick={() => {
                      select(e.id);
                      setError('');
                    }}
                  >
                    <span className='shrink-0'>
                      <Silhouette session={s} />
                    </span>
                    <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>
                      <strong>{pieceTitle(fixture, e.id)}</strong>
                      {fixture.pieceDisplayNames.has(e.id) &&
                        fixture.pieceDisplayNames.get(e.id) !== e.id && (
                          <span className='block'>{e.id}</span>
                        )}
                    </span>
                    <span className='max-w-[45%] text-right [overflow-wrap:anywhere]'>
                      {!plan && e.include && !pendingAssignments(review).length ? '✓ ' : ''}
                      {status}
                      {!!review?.rows.length && !!review.fileMarks?.length && (
                        <span className='block'>{s?.dxf ? 'File marks' : 'Marks differ'}</span>
                      )}
                      {!!review?.rows.length &&
                        review.issues.some((i) => i.reason !== 'Kept in project') && (
                          <span className='block'>Partial</span>
                        )}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
          <div className='flex flex-col min-h-0 min-w-0 flex-1'>
            {session && (plan || !session.markSize) && (
              <Pattern key={id} session={session} edit={preview} />
            )}
            {!plan && active?.issue && <p className='p-2 text-center'>{active.issue}</p>}
            {!plan &&
              session &&
              (session.review
                ? !!(
                    session.review.rows.length ||
                    session.review.assignments?.length ||
                    session.review.issues.length ||
                    session.review.fileMarks?.length
                  )
                : !!session.contours) && (
                <div
                  key={'review-' + id}
                  data-grade-revision=''
                  className={
                    session.markSize
                      ? 'flex-1 overflow-auto p-2 min-h-0'
                      : 'max-h-[42%] overflow-auto border-t border-borderColor p-2'
                  }
                >
                  <SupplierRuleReview
                    project
                    session={session}
                    update={(s) => patch({ session: s })}
                  />
                </div>
              )}
          </div>
        </div>
        {plan && !!plan.edits[0].dependencies?.locals.length && (
          <div className='max-h-16 overflow-auto px-3 break-words'>
            Local exceptions ·{' '}
            {plan.edits[0].dependencies.locals
              .map((d) => d.pieceId + ' / ' + d.point + ' / ' + d.size)
              .join(', ')}
          </div>
        )}
        {extra && (
          <div className='max-h-16 overflow-auto px-3 break-words'>Only in file · {extra}</div>
        )}
        {(error || stale) && (
          <p role='alert' className='text-error px-3'>
            {stale ? 'Project changed. Compare the files again.' : error}
          </p>
        )}
        <div className='flex flex-wrap gap-2 px-3 py-2 items-center border-t border-borderColor'>
          {entries === initial ? (
            <span>
              Compare DXF + RUL or a set of size DXFs. Changes stay separate until you apply.
            </span>
          ) : plan ? (
            <span>
              {chosen.length} selected
              {plan.edits.length > chosen.length &&
                ' · ' + (plan.edits.length - chosen.length) + ' linked'}
              {entries.length > plan.edits.length &&
                ' · ' + (entries.length - plan.edits.length) + ' unchanged'}
              {skipped > 0 && ' · Skipped sizes or files on ' + skipped + ' pieces'}
            </span>
          ) : (
            <>
              <span role='status'>
                {total
                  ? chosen.length + ' of ' + total + ' updates selected'
                  : entries.every(
                        (e) => e.session?.review && !e.issue && !e.session.review.issues.length,
                      )
                    ? marks ||
                      ruleChanges.length ||
                      entries.some((e) => e.session?.review?.assignments?.length)
                      ? 'No cut updates.'
                      : 'No matching updates.'
                    : 'Check file assignments'}
                {pending
                  ? ' · ' + pending + ' to match'
                  : conflicts
                    ? ' · ' + conflicts + ' unresolved'
                    : ''}
                {marks
                  ? ' · File marks excluded on ' + marks + (marks === 1 ? ' piece' : ' pieces')
                  : ''}
              </span>
              {session?.contours && (
                <Button
                  size='xs'
                  variant='secondary'
                  disabled={busy}
                  onClick={() =>
                    run(() => {
                      if (session.review)
                        patch({
                          session: {
                            ...session,
                            review: undefined,
                            inspect: undefined,
                            choices: new Map(),
                          },
                          include: false,
                        });
                      else
                        patch(
                          ready({
                            ...session,
                            review: reviewContourSet(session.model, session.contours!),
                          }),
                        );
                    })
                  }
                >
                  {session.review ? 'Edit cuts' : 'Check cuts'}
                </Button>
              )}
              {!!session?.review?.rows.length && (
                <Button
                  size='xs'
                  variant='secondary'
                  disabled={busy}
                  onClick={() => patch({ include: !active?.include })}
                >
                  {active?.include ? 'Exclude piece' : 'Include piece'}
                </Button>
              )}
            </>
          )}
          <Button
            size='xs'
            className='ml-auto'
            variant='secondary'
            onClick={() => {
              if (plan) {
                setPlan(undefined);
                setError('');
              } else onClose();
            }}
          >
            {plan ? 'Back' : 'Cancel'}
          </Button>
          {!!total && (
            <Button
              size='xs'
              variant='main'
              disabled={!chosen.length || !!conflicts || !!pending || busy || stale}
              onClick={() =>
                run(() => {
                  if (plan) {
                    if (plan.workspace !== workspace || plan.fixture !== fixture)
                      throw new Error('Compare again.');
                    onApply(plan.next);
                    onClose();
                    return;
                  }
                  const result = planRevisions(
                    workspace,
                    fixture,
                    chosen.map((e) => ({
                      review: e.session!.review!,
                      choices: e.session!.choices,
                    })),
                  );
                  setPlan(result);
                  if (!active?.include) select(chosen[0].id);
                })
              }
            >
              {plan ? 'Apply update' : 'Preview selected'}
            </Button>
          )}
        </div>
      </div>
    </ConfirmationModal>
  );
}

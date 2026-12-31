import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Select } from 'ui';
import { downloadFile } from 'lib/pattern-export/download';
import { Command } from './contour-controls';
import type { ContourPlan } from './contour-review';
import type { Tolerance } from './contour-seams';
import type { ShirtFixture } from './fixture';
import type { MarkDecision } from './native-marks';
import type { ShirtPieceEdits } from './piece-edits';
import type { ProductionOptions, ProductionResult } from './production-check';
import type { ShirtDxfSource } from './export-project';
import { ProductionSurvey, rowKey } from './production-survey-view';
import type { GroupChange, GroupPlan } from './production-group';
import { pairTitle, type GradePair, type ProductionIssue } from './production-issue';
import { checkMarkSeams, placedMarkIndex, reviewMarks, type ReviewMark } from './production-marks';
import { ProductionPair } from './production-pair-view';
import type { PairChange, PairMode } from './production-pair';
import { ProductionPaper } from './production-paper';
import { inspectPattern } from './studio-check';

export type ProductionEntry = {
  pieceId?: string;
  mark?: string;
  index?: number;
  file?: boolean;
  survey?: boolean;
  target?: string;
  pair?: boolean;
  finding?: ProductionIssue;
};
type Props = {
  fixture: ShirtFixture;
  base: ShirtFixture;
  edits: ShirtPieceEdits;
  plan: Pick<ContourPlan, 'geometry' | 'poms' | 'rules'>;
  skipped: ReadonlySet<string>;
  tolerance: Tolerance;
  initial: ProductionEntry;
  check?: ProductionResult;
  retry: () => void;
  undo?: () => void;
  redo?: () => void;
  disabled: boolean;
  change: (
    item: ReviewMark,
    decision: MarkDecision | undefined,
    items: ReviewMark[],
    apply: boolean,
  ) => ShirtFixture;
  changePair: PairChange;
  prepareGroup: GroupChange;
  commitGroup: (plan: GroupPlan) => void;
  options: ProductionOptions;
  source: ShirtDxfSource;
  contour: (
    id: string,
    internal?: boolean,
    finding?: Pick<ProductionIssue, 'paths'> & { target?: string },
  ) => void;
  grade: (pieceId: string, pair: GradePair) => void;
  exit: () => void;
  edit: (id: string, seam?: string) => void;
  sew: () => void;
  switchSize?: (size: string, entry: ProductionEntry) => void;
};
type Section = 'survey' | 'finding' | 'marks' | 'drawing' | 'seams' | 'file' | 'pair';
const issueTitle = (issue: ProductionIssue) => {
  switch (issue.code) {
    case 'notch':
      return 'Notch off the cut edge';
    case 'fabric':
      return 'Different fabric';
    case 'grain':
      return 'Check grainline';
    case 'stitch':
      return 'Missing stitch line';
    case 'cut':
      return 'Set seam allowance';
    case 'G20-nested-piece':
      return 'Check nested outlines';
    case 'G5-features':
      return 'Check drill marks and internal lines';
    case 'G16-glyphs':
      return 'Check marks inside piece';
    case 'G8-monotone':
      return 'Check the order of graded outlines';
    case 'size':
      return 'Check size range';
    case 'outline':
      return 'Check contours';
    case 'readback':
      return 'DXF differs after reopening';
    default:
      return 'Check production DXF';
  }
};
function nextStep(issue: ProductionIssue) {
  switch (issue.code) {
    case 'size':
      return 'Compare the piece set and outlines across sizes. You can save the working ZIP while you review them.';
    case 'G8-monotone':
      return 'Compare adjacent sizes in Grading and check that each outline follows the size order.';
    case 'fabric':
      return 'Check this piece’s material. Use the project ZIP to keep separate fabric files.';
    case 'grain':
      return 'Check the grainline on this piece before cutting.';
    case 'cut':
      return 'Add the cut outside the stitch line. Choose 0 mm only if the two lines coincide.';
    case 'stitch':
      return 'Keep the original cut and add a stitch line inside, or use the outline as the stitch line.';
    case 'G5-features':
    case 'G16-glyphs':
      return 'Check which lines and marks belong to the pattern and which are annotations.';
    case 'G20-nested-piece':
      return 'Review the inner contour and confirm which piece it belongs to.';
    default:
      return;
  }
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function ProductionReview(props: Props) {
  const {
    fixture,
    base,
    edits,
    plan,
    skipped,
    tolerance,
    initial,
    check,
    retry,
    undo,
    redo,
    disabled,
    change,
    exit,
    edit,
    sew,
    switchSize,
  } = props;
  const size = fixture.projection.sizeToken;
  const name = (id: string) => fixture.pieceDisplayNames.get(id) ?? id;
  const items = useMemo(() => reviewMarks(base, edits), [base, edits]);
  const checks = useMemo(
    () => inspectPattern({ ...plan, edits, candidate: fixture }, skipped, tolerance),
    [
      fixture,
      edits,
      plan.geometry,
      plan.rules,
      plan.poms,
      skipped,
      tolerance.limit,
      tolerance.unit,
    ],
  );
  const seams = checks.filter((c) => c.seam);
  const drawing = checks.filter(
    (c) =>
      !c.seam &&
      c.title !== 'Assembly not checked' &&
      !(c.title === 'Imported notch' && items.some((m) => m.id === c.id && !m.choice)),
  );
  const remaining = items.filter((m) => !m.choice);
  const issue = check?.status === 'blocked' ? check.issue : undefined;
  const findMark = ({ pieceId, mark, index }: ProductionEntry) => {
    const exact = items.findIndex((m) => m.id === pieceId && m.mark.key === mark);
    if (exact >= 0 || index === undefined) return exact;
    // The writer omits notches converted to lines. Its physical index
    // addresses the filtered list, not the original import.
    return items.findIndex(
      (m) => m.id === pieceId && !m.choice && placedMarkIndex(items, m) === index,
    );
  };
  const suggestion = issue && nextStep(issue);
  const sourceRow = issue?.mark && issue.size === size ? items[findMark(issue)] : undefined;
  function pieceFinding(id?: string) {
    if (!id) return -1;
    const related = drawing.findIndex((row) => row.id === id && row.level !== 'ok');
    return related < 0 ? drawing.findIndex((row) => row.id === id) : related;
  }
  const start = findMark(initial);
  const paper = start < 0 ? pieceFinding(initial.pieceId) : -1;
  const startPair = initial.pair
    ? fixture.pieces.findIndex((p) => p.pieceId === initial.pieceId)
    : -1;
  const [group, selectGroup] = useState<'outlines' | 'grain'>();
  const [reviewPiece, review] = useState(initial.pieceId);
  const [surveyTarget, locate] = useState(initial.target);
  const [focus, setFocus] = useState(initial.finding);
  const [pairIndex, selectPair] = useState(0);
  const [section, show] = useState<Section>(
    initial.survey
      ? 'survey'
      : focus
        ? 'finding'
        : startPair >= 0
          ? 'pair'
          : initial.file
            ? 'file'
            : paper >= 0
              ? 'drawing'
              : start >= 0 || remaining.length
                ? 'marks'
                : 'file',
  );
  const [cursor, page] = useState(
    startPair >= 0
      ? startPair
      : paper >= 0
        ? paper
        : start >= 0
          ? start
          : Math.max(0, items.indexOf(remaining[0])),
  );
  const [gesture, drag] = useState(false);
  const [mode, selectMode] = useState<PairMode>();
  const paired = section === 'pair';
  const focused = section === 'finding' ? focus : undefined;
  // A size switch starts another asynchronous verification. Don't silently
  // substitute a new finding for the one the operator followed.
  const directed =
    focused &&
    issue &&
    issue.code === focused.code &&
    issue.size === focused.size &&
    issue.pieceId === focused.pieceId &&
    issue.size === size
      ? issue
      : undefined;
  const activeIssue = focused ? directed : issue;
  const pairOptions = activeIssue?.gradePairs;
  const gradePair = pairOptions?.[pairIndex] ?? pairOptions?.[0];
  const goGrade = () => {
    if (!gradePair || !activeIssue?.pieceId || disabled || !check || gesture) return;
    try {
      check.assertCurrent?.();
      props.grade(activeIssue.pieceId, gradePair);
    } catch (error) {
      warn(errorText(error));
    }
  };
  const [pairBack, backTo] = useState<Section>('drawing');
  const [error, warn] = useState('');
  const [pending, preview] = useState<MarkDecision>();
  const [note, announce] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const root = dialog.current!;
    root.showModal();
    return () => root.close();
  }, []);
  const item = section === 'marks' ? items[cursor] ?? items[0] : undefined;
  const decision = item
    ? pending?.key === item.mark.key
      ? pending
      : item.choice ?? { action: 'edge' as const, key: item.mark.key }
    : undefined;
  const internal = decision?.action === 'internal';
  const target = decision?.at ?? item?.mark.q;
  const previous = useMemo(
    () => (item ? checkMarkSeams(fixture, item.id, tolerance, skipped) : []),
    [fixture, item?.id, tolerance.unit, tolerance.limit, skipped],
  );
  const sizeCount =
    (check?.status === 'passed' ? check.sizes.length : fixture.sizeOptions.length) || 1;
  const result = useMemo(() => {
    if (!item || !decision) return;
    try {
      const after = change(item, decision, items, false);
      const seams = checkMarkSeams(after, item.id, tolerance, skipped);
      return {
        seams: seams.map((s) => {
          const before = previous.find((row) => row.id === s.id);
          return {
            ...s,
            before:
              before && (before.pairs !== s.pairs || before.issue !== s.issue) ? before : undefined,
          };
        }),
      };
    } catch (e) {
      return { error: errorText(e) };
    }
  }, [item, pending, fixture, tolerance.unit, tolerance.limit, skipped]);
  const rows = section === 'seams' ? seams : section === 'drawing' ? drawing : [];
  const row = rows[cursor] ?? rows[0];
  const current =
    issue?.pieceId && fixture.pieces.some((p) => p.pieceId === issue.pieceId)
      ? issue.pieceId
      : undefined;
  const id =
    focused?.pieceId ??
    (paired ? fixture.pieces[cursor]?.pieceId : item?.id ?? row?.id) ??
    current ??
    fixture.pieces[0]!.pieceId;
  const otherSize = issue?.size && issue.size !== size ? issue.size : undefined;
  const blocked = drawing.filter((c) => c.level === 'blocked').length;
  const warnings = drawing.filter((c) => c.level === 'check').length;
  const reviewSeams = seams.filter((c) => c.level !== 'ok' || c.noTarget).length;
  const count = paired ? fixture.pieces.length : section === 'marks' ? items.length : rows.length;
  const pick = (tab: Section, index = 0) => {
    selectMode(undefined);
    selectGroup(undefined);
    if (tab !== 'pair' && tab !== 'finding') selectPair(0);
    show(tab);
    page(Math.max(0, index));
    preview(undefined);
    warn('');
    announce('');
  };
  const inspectPair = () => {
    backTo(section);
    pick(
      'pair',
      fixture.pieces.findIndex((p) => p.pieceId === id),
    );
  };
  const leavePair = () => pick(pairBack, pairBack === 'drawing' ? pieceFinding(id) : 0);
  function history(direction: -1 | 1) {
    if (mode || group) return;
    if (gesture || disabled) return;
    try {
      (direction === -1 ? undo : redo)?.();
      preview(undefined);
      warn('');
      announce('');
    } catch (e) {
      warn(errorText(e));
    }
  }
  function apply(restore = false) {
    if (!item || !decision || disabled || gesture) return;
    try {
      change(item, restore ? undefined : decision, items, true);
      const next =
        remaining.find((m) => m !== item && items.indexOf(m) > cursor) ??
        remaining.find((m) => m !== item);
      if (!restore && next) pick('marks', items.indexOf(next));
      else pick(restore ? 'marks' : 'file', restore ? cursor : 0);
      announce(
        name(item.id) +
          ' · ' +
          (restore
            ? 'Original restored'
            : internal
              ? 'Kept as internal line'
              : 'Notch placed on cut'),
      );
    } catch (e) {
      warn(errorText(e));
    }
  }
  const nav = (tab: Section, label: string, count: string, empty = false) => (
    <Button
      type='button'
      variant='surface'
      size='sm'
      className='flex min-h-8 min-w-0 items-center justify-center gap-1 px-1 sm:px-3 uppercase aria-pressed:bg-textColor aria-pressed:text-bgColor'
      aria-pressed={section === tab}
      disabled={empty || gesture}
      aria-label={'Review ' + label}
      onClick={() =>
        pick(
          tab,
          tab === 'marks'
            ? items.indexOf(remaining[0])
            : tab === 'drawing' && focused
              ? pieceFinding(id)
              : 0,
        )
      }
    >
      {label} {count}
    </Button>
  );
  function inspectFile() {
    if (!issue) return;
    try {
      check?.assertCurrent?.();
    } catch (error) {
      warn(errorText(error));
      retry();
      return;
    }
    const { pieceId, mark } = issue;
    const source = findMark(issue);
    if (otherSize) {
      switchSize?.(otherSize, {
        pieceId,
        mark,
        index: issue.index,
        finding: mark ? undefined : issue,
      });
      return;
    }
    if (mark && source >= 0) {
      pick('marks', source);
      return;
    }
    if (current) {
      setFocus(issue);
      pick('finding');
    }
  }
  const gradeAction = gradePair && (
    <Button
      type='button'
      variant='main'
      size='sm'
      data-contour-command=''
      className='max-w-full whitespace-normal text-small normal-case tracking-normal [overflow-wrap:anywhere]'
      disabled={disabled || gesture}
      aria-label='Compare sizes'
      title='Compare sizes'
      onClick={goGrade}
    >
      grading · {gradePair.peer} ↔ {gradePair.size}
    </Button>
  );
  const choosePair =
    pairOptions && pairOptions.length > 1 && gradePair ? (
      <Select
        native
        className='min-w-0 max-w-full text-small [@media(any-pointer:coarse)]:min-h-11'
        aria-label='Compare size pair'
        value={String(pairOptions.indexOf(gradePair))}
        onChange={(e) => selectPair(Number(e.target.value))}
      >
        {pairOptions.map((p, i) => (
          <option key={i} value={i}>
            {p.peer} ↔ {p.size} · {pairTitle(p)}
          </option>
        ))}
      </Select>
    ) : undefined;
  const message = error || result?.error;
  return (
    <dialog
      ref={dialog}
      data-production-review=''
      data-review-issue={focused?.code}
      data-review-size={size}
      data-review-piece={section === 'file' ? undefined : id}
      aria-label='Production check'
      className='m-0 h-dvh w-full max-h-none max-w-none bg-bgColor text-textColor text-small'
      onCancel={(e) => {
        e.preventDefault();
        if (group) selectGroup(undefined);
        else if (mode) selectMode(undefined);
        else if (paired) leavePair();
        else if (focused) pick('file');
        else if (!gesture) exit();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.target instanceof HTMLInputElement && e.key !== 'Escape') return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          // A preview has no history entry yet. Never undo an older edit
          // behind the group selection while reviewing a proposal.
          if (group) selectGroup(undefined);
          else history(e.shiftKey ? 1 : -1);
        }
      }}
    >
      <div className='flex h-full flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] [@media(any-pointer:coarse)]:[--menu-row:calc(var(--spacing)*11)] [@media(any-pointer:coarse)]:[&_button]:min-h-11 [@media(any-pointer:coarse)]:[&_button]:min-w-11'>
        {!group && (
          <header className='flex shrink-0 items-center gap-1 border-b border-borderColor px-1'>
            <Command
              label={paired ? 'Back to check' : 'Back to pattern'}
              disabled={gesture}
              onClick={paired ? leavePair : exit}
            >
              {paired ? '← check' : '← pattern'}
            </Command>
            <span className='mr-auto truncate border-l border-borderColor pl-2'>
              {paired ? 'Stitch & cut' : 'Check'} · {size}
            </span>
            <Command
              label='Undo'
              disabled={!undo || gesture || disabled || !!mode || !!group}
              onClick={() => history(-1)}
            >
              undo
            </Command>
            <Command
              label='Redo'
              disabled={!redo || gesture || disabled || !!mode || !!group}
              onClick={() => history(1)}
            >
              redo
            </Command>
          </header>
        )}
        {!paired && !group && (
          <div
            className='grid grid-cols-[0.7fr_1.2fr_1.2fr_1fr_0.9fr] border-b border-borderColor bg-pageBg text-control sm:flex sm:justify-center sm:gap-3'
            role='group'
            aria-label='Production checks'
          >
            {nav('survey', 'all', '')}
            {nav('marks', 'notches', String(remaining.length), !items.length)}
            {nav('drawing', 'drawing', String(blocked + warnings), !drawing.length)}
            {nav('seams', 'seams', seams.length ? String(reviewSeams) : '–')}
            {nav('file', 'DXF', issue ? '!' : check ? '✓' : '…')}
          </div>
        )}
        {focused && (
          <div className='flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-borderColor px-2 py-1'>
            <span data-review-title='' className='min-w-0 break-words'>
              {name(id)} · {issueTitle(focused)}
            </span>
          </div>
        )}
        {!!count && (
          <div className='flex shrink-0 items-center border-b border-borderColor px-1'>
            <Command
              label='Previous item'
              disabled={gesture || count === 1}
              onClick={() => pick(section, (cursor + count - 1) % count)}
            >
              ←
            </Command>
            <Select
              native
              className='min-w-0 flex-1 border-0 text-small [@media(any-pointer:coarse)]:min-h-11'
              aria-label='Check item'
              disabled={gesture}
              value={cursor < count ? cursor : 0}
              onChange={(e) => pick(section, Number(e.target.value))}
            >
              {paired
                ? fixture.pieces.map(({ pieceId }, i) => (
                    <option key={pieceId} value={i}>
                      {i + 1}/{count} · {name(pieceId)}
                    </option>
                  ))
                : section === 'marks'
                  ? items.map((m, i) => (
                      <option key={m.key} value={i}>
                        {i + 1}/{count} · {name(m.id)} · notch {m.mark.index + 1}
                        {m.choice ? ' ✓' : ''}
                      </option>
                    ))
                  : rows.map((r, i) => (
                      <option key={i} value={i}>
                        {i + 1}/{count} · {name(r.id)} · {r.title}
                      </option>
                    ))}
            </Select>
            <Command
              label='Next item'
              disabled={gesture || count === 1}
              onClick={() => pick(section, (cursor + 1) % count)}
            >
              →
            </Command>
          </div>
        )}
        {section === 'survey' ? (
          <ProductionSurvey
            fixture={fixture}
            base={base}
            edits={edits}
            source={props.source}
            options={props.options}
            check={check}
            checks={checks}
            tolerance={tolerance}
            skipped={skipped}
            group={group}
            select={selectGroup}
            disabled={disabled}
            canSwitch={!!switchSize}
            initial={reviewPiece}
            target={surveyTarget}
            prepare={props.prepareGroup}
            commit={props.commitGroup}
            open={(row) => {
              const key = row.id;
              review(key);
              locate(rowKey(row));
              if (row.release?.gradePairs?.length) {
                goGrade();
                return;
              }
              if (row.role === 'size') {
                pick('file');
                return;
              }
              if (row.size !== size) {
                switchSize?.(row.size, { pieceId: key, survey: true, target: rowKey(row) });
                return;
              }
              if (!key) {
                pick('file');
                return;
              }
              if (row.role === 'mark' && row.mark) {
                const index = findMark({ pieceId: key, mark: row.mark, index: row.index });
                if (index >= 0) {
                  pick('marks', index);
                  return;
                }
              }
              if (row.role === 'cut' || row.role === 'stitch') {
                backTo('survey');
                pick(
                  'pair',
                  fixture.pieces.findIndex((p) => p.pieceId === key),
                );
                return;
              }
              if (row.role === 'internal' || row.role === 'contour' || row.role === 'mark') {
                props.contour(key, row.role === 'internal', {
                  paths: row.paths,
                  target: rowKey(row),
                });
                return;
              }
              if (row.release && row.role !== 'material') {
                pick('file');
                return;
              }
              if (row.title === 'Assembly not checked') {
                sew();
                return;
              }
              edit(key, row.seam);
            }}
          />
        ) : paired ? (
          <ProductionPair
            key={id}
            id={id}
            base={base}
            fixture={fixture}
            edits={edits}
            tolerance={tolerance}
            skipped={skipped}
            mode={mode}
            select={selectMode}
            change={props.changePair}
            disabled={disabled}
            open={() => props.contour(id)}
            review={() => pick('file')}
            fileStatus={check?.status === 'passed' ? 'DXF ✓' : issue ? 'DXF !' : 'checking…'}
          />
        ) : section === 'file' ? (
          <div className='min-h-0 flex-1 overflow-y-auto'>
            <div className='mx-auto grid max-w-xl gap-3 p-3 sm:pt-12'>
              <div className='flex justify-between border-b border-textColor py-2'>
                <span>Production DXF</span>
                <span>
                  {sizeCount} {sizeCount === 1 ? 'size' : 'sizes'}
                </span>
              </div>
              {note && <p role='status'>{note}</p>}
              <div className='flex items-center justify-between gap-2 border-b border-hairline'>
                <div>
                  Drawing · {size}
                  <div className='text-labelColor'>
                    {blocked + remaining.length} blocked · {warnings} to review
                  </div>
                </div>
                <Command
                  disabled={!drawing.length && !items.length}
                  onClick={() =>
                    remaining.length ? pick('marks', items.indexOf(remaining[0])) : pick('drawing')
                  }
                >
                  review →
                </Command>
              </div>
              <div className='flex items-center justify-between gap-2 border-b border-hairline'>
                <div>
                  Assembly · {size}
                  <div className='text-labelColor'>
                    {!seams.length
                      ? 'Not checked · no seams'
                      : reviewSeams + ' of ' + seams.length + ' to review'}
                  </div>
                </div>
                <Command onClick={() => pick('seams')}>seams →</Command>
              </div>
              <div
                data-production-file={check?.status ?? 'pending'}
                role='status'
                className='grid gap-2 py-2'
              >
                {issue ? (
                  <>
                    <span className='font-medium'>{issueTitle(issue)}</span>
                    {choosePair}
                    <span>
                      {[issue.pieceId && name(issue.pieceId), issue.size]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {issue.code === 'notch' ? (
                      <p className='text-labelColor'>
                        {sourceRow && (
                          <>
                            Notch {sourceRow.mark.index + 1} · {sourceRow.mark.d.toFixed(2)} mm to
                            cut ·{' '}
                          </>
                        )}
                        Compare the source mark with the cut edge before moving it.
                      </p>
                    ) : suggestion ? (
                      <>
                        <p>{suggestion}</p>
                        <details className='text-labelColor'>
                          <summary>File details</summary>
                          <p className='max-h-28 overflow-y-auto break-words'>{issue.detail}</p>
                        </details>
                      </>
                    ) : (
                      <p className='max-h-28 overflow-y-auto break-words text-labelColor'>
                        {issue.detail}
                      </p>
                    )}
                    {otherSize && !switchSize && <p>Save placement before switching sizes.</p>}
                  </>
                ) : check?.status === 'passed' ? (
                  <>
                    DXF reopened · {check.sizes.join(' · ')}
                    <p className='text-labelColor'>File verified. Check assembly separately.</p>
                  </>
                ) : (
                  'Checking outlines and reopening the DXF…'
                )}
              </div>
              <div className='flex flex-wrap justify-end gap-2'>
                <Command
                  disabled={disabled || !check}
                  onClick={() => {
                    warn('');
                    retry();
                  }}
                >
                  check again
                </Command>
                {current &&
                  !otherSize &&
                  (issue?.code === 'cut' ||
                    issue?.code === 'stitch' ||
                    issue?.code === 'readback') && (
                    <Command main label='Stitch and cut' disabled={disabled} onClick={inspectPair}>
                      stitch & cut
                    </Command>
                  )}
                {gradeAction}
                {issue && (current || otherSize) && (
                  <Button
                    type='button'
                    variant={gradePair ? 'secondary' : 'main'}
                    size='sm'
                    disabled={disabled || (!!otherSize && !switchSize)}
                    onClick={inspectFile}
                  >
                    {otherSize ? 'open ' + otherSize : sourceRow ? 'show notch' : 'show piece'}
                  </Button>
                )}
                {check?.status === 'passed' && (
                  <Button
                    type='button'
                    variant='main'
                    size='sm'
                    disabled={disabled}
                    onClick={() => {
                      try {
                        check.assertCurrent();
                        downloadFile(
                          check.output.blob,
                          check.output.fileName,
                          'application/dxf',
                          dialog.current!,
                        );
                      } catch (e) {
                        warn(errorText(e));
                        retry();
                      }
                    }}
                  >
                    download dxf
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <ProductionPaper
            key={item?.key ?? id}
            fixture={item ? base : fixture}
            id={id}
            paths={
              directed?.paths ??
              (section === 'drawing' && !otherSize && issue?.pieceId === id
                ? issue.paths ?? row?.paths
                : row?.paths)
            }
            finding={directed}
            item={item}
            choices={item ? items : undefined}
            internal={internal}
            target={target}
            onPlace={
              item && !disabled
                ? (at) => preview({ key: item.mark.key, action: 'edge', at })
                : undefined
            }
            onGesture={drag}
          />
        )}
        {item && decision && target && (
          <footer className='flex max-h-[42%] shrink-0 flex-col gap-1 overflow-y-auto border-t border-borderColor px-2 py-1 sm:flex-row sm:items-center sm:justify-between'>
            <div className='min-w-0'>
              <p className='flex flex-wrap gap-x-2'>
                <span>Source</span>
                <span className='text-highlightColor'>
                  {internal
                    ? 'Internal line'
                    : Math.hypot(target.x - item.mark.n.at.x, target.y - item.mark.n.at.y).toFixed(
                        2,
                      ) + ' mm to cut'}
                </span>
                {!internal && <span className='text-labelColor'>Drag blue point</span>}
              </p>
              {result?.seams?.length ? (
                <details>
                  <summary className='cursor-pointer'>
                    {result.seams.length} linked · {result.seams.filter((s) => s.before).length}{' '}
                    changed · {result.seams.filter((s) => s.issue).length} to review
                  </summary>
                  {result.seams.map((s) => (
                    <p key={s.id}>
                      {s.name} ·{' '}
                      {s.before && (
                        <>
                          {s.before.pairs} pairs · {s.before.issue ?? 'Within tolerance'} →{' '}
                        </>
                      )}
                      {s.pairs} pairs · {s.issue ?? 'Within tolerance'}
                    </p>
                  ))}
                </details>
              ) : (
                <p className='text-labelColor'>{result?.seams ? 'No linked seams' : ''}</p>
              )}
              {message && (
                <p role='alert' className='text-error'>
                  {message}
                </p>
              )}
            </div>
            <div className='flex flex-wrap items-center justify-end gap-1'>
              {(item.choice || decision.at) && (
                <Command
                  disabled={gesture || disabled}
                  onClick={() => (item.choice ? apply(true) : preview(undefined))}
                >
                  {item.choice ? 'restore' : 'reset'}
                </Command>
              )}
              {item.mark.inside && (
                <Command
                  disabled={gesture}
                  pressed={internal}
                  label='Keep as internal line'
                  onClick={() => preview({ key: item.mark.key, action: 'internal' })}
                >
                  internal
                </Command>
              )}
              <Command
                disabled={gesture}
                pressed={!internal}
                label='Move notch to cut'
                onClick={() => preview({ key: item.mark.key, action: 'edge' })}
              >
                to cut
              </Command>
              <Command
                main
                disabled={!!result?.error || gesture || disabled || decision === item.choice}
                label='Apply mark'
                onClick={() => apply()}
              >
                apply
              </Command>
            </div>
          </footer>
        )}
        {focused && (
          <footer className='flex max-h-[38%] shrink-0 flex-wrap items-center justify-between gap-2 overflow-auto border-t border-borderColor p-2'>
            {!check ? (
              <span role='status'>Checking this size…</span>
            ) : !directed ? (
              <>
                <span role='status'>The check changed. Review the current result.</span>
                <Command onClick={() => pick('file')}>review dxf</Command>
              </>
            ) : (
              <>
                <span className='min-w-0 flex-1 basis-44 break-words'>
                  {nextStep(directed) ?? directed.detail}
                </span>
                <div className='ml-auto flex max-w-full flex-wrap items-center justify-end gap-1'>
                  {choosePair}
                  {(directed.code === 'cut' ||
                    directed.code === 'stitch' ||
                    directed.code === 'readback') && (
                    <Command main label='Stitch and cut' disabled={disabled} onClick={inspectPair}>
                      stitch & cut
                    </Command>
                  )}
                  {gradeAction}
                  {!gradePair && (
                    <Command
                      main={directed.code !== 'cut' && directed.code !== 'stitch'}
                      disabled={disabled}
                      onClick={() => edit(id)}
                    >
                      edit piece
                    </Command>
                  )}
                </div>
              </>
            )}
          </footer>
        )}
        {!item && !paired && !focused && section !== 'file' && section !== 'survey' && (
          <footer className='flex max-h-40 shrink-0 flex-wrap items-center justify-between gap-x-2 overflow-auto border-t border-borderColor p-2'>
            <span className={row?.level === 'blocked' ? 'text-error' : ''}>
              {row?.why ?? 'No seams assigned. Connect two edges in Sewing.'}
            </span>
            <div className='ml-auto flex items-center gap-1'>
              {section === 'drawing' && row && (
                <Command label='Stitch and cut' disabled={disabled} onClick={inspectPair}>
                  stitch & cut
                </Command>
              )}
              <Command main disabled={disabled} onClick={() => (row ? edit(id, row.seam) : sew())}>
                {!row ? 'Sewing' : row.seam ? 'edit seam' : 'edit piece'}
              </Command>
            </div>
          </footer>
        )}
        {!item && error && (
          <p role='alert' className='px-2 text-error'>
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}

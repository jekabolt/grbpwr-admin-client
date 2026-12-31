import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, CheckboxCommon, Input, Select } from 'ui';
import { Command } from './contour-controls';
import type { ShirtFixture } from './fixture';
import type { ShirtDxfSource } from './export-project';
import type { ShirtPieceEdits } from './piece-edits';
import type { ProductionOptions, ProductionResult } from './production-check';
import type { Finding } from './studio-check';
import type { Tolerance } from './contour-seams';
import { inspectRange, productionSurvey, type WorkItem } from './production-survey';
import {
  groupException,
  layersFor,
  type GroupPlan,
  type GroupChoice,
  type GroupChange,
} from './production-group';
import { pairGauge, pairNotches, pairOptions } from './production-pair';
import { checkMarkSeams } from './production-marks';
import { ProductionPaper } from './production-paper';

// On short landscape phones a stacked list leaves only one row visible
// and competes with the pattern for vertical space.
const split = 'flex min-h-0 flex-1 flex-col landscape:flex-row sm:flex-row';
const rail =
  'max-h-[36%] shrink-0 overflow-y-auto overscroll-contain border-b border-borderColor landscape:max-h-none landscape:border-r landscape:border-b-0 max-sm:landscape:w-[min(36%,11rem)] sm:max-h-none sm:border-r sm:border-b-0';

type Group = 'outlines' | 'grain';
type Props = {
  fixture: ShirtFixture;
  base: ShirtFixture;
  edits: ShirtPieceEdits;
  source: ShirtDxfSource;
  options: ProductionOptions;
  check?: ProductionResult;
  checks: Finding[];
  tolerance: Tolerance;
  skipped: ReadonlySet<string>;
  disabled: boolean;
  initial?: string;
  target?: string;
  open: (row: WorkItem) => void;
  canSwitch: boolean;
  prepare: GroupChange;
  commit: (plan: GroupPlan) => void;
  group?: Group;
  select: (g?: Group) => void;
};
type Range = Awaited<ReturnType<typeof inspectRange>>;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const outlines = (r: WorkItem) => r.role === 'stitch' || r.role === 'cut';
const grain = (r: WorkItem) => r.role === 'grain';
const nameOf = (f: ShirtFixture, id: string) => f.pieceDisplayNames.get(id) ?? id;
export const rowKey = (r: WorkItem) =>
  JSON.stringify([
    r.size,
    r.id,
    r.role,
    r.role === 'piece' ? r.title : undefined,
    r.mark,
    r.seam,
    r.index,
  ]);
const verbs = {
  stitch: 'stitch & cut',
  cut: 'stitch & cut',
  grain: 'set grain',
  internal: 'edit lines',
  mark: 'review notch',
  seam: 'edit seam',
  size: 'review',
  contour: 'edit contour',
  piece: 'edit piece',
  material: 'material',
};

export function ProductionSurvey(props: Props) {
  const {
    fixture,
    source,
    options,
    checks,
    check,
    initial,
    open,
    canSwitch,
    select,
    group,
    disabled,
  } = props;
  const size = fixture.projection.sizeToken;
  const [range, setRange] = useState<{ fixture: ShirtFixture; data?: Range; error?: string }>();
  const [filter, chooseSize] = useState('');
  const [focus, show] = useState(props.target);
  const [single, include] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const [message, tell] = useState('');
  const [revision, restart] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setRange(undefined);
    if (!check) return;
    void inspectRange(fixture, source, options, ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setRange({ fixture, data });
      },
      (e) => {
        if (!ctrl.signal.aborted) setRange({ fixture, error: reason(e) });
      },
    );
    return () => ctrl.abort();
  }, [fixture, source, options, check, revision]);
  const snapshot = check && range?.fixture === fixture ? range : undefined;
  const survey = useMemo(
    () =>
      productionSurvey(
        fixture,
        source,
        options,
        snapshot?.data?.peers ?? new Map(),
        checks,
        check?.status === 'blocked' ? check.issue : undefined,
      ),
    [fixture, source, options, snapshot, checks, check],
  );
  const { drawings, sizes } = survey;
  const all = survey.rows.filter((r) => snapshot?.data || r.size === size);
  const current = all.filter((r) => r.size === size && (!filter || filter === size));
  const pairs = current.filter(outlines),
    grains = current.filter(grain);
  const visible = filter ? all.filter((r) => r.size === filter) : all;
  const row =
    visible.find((r) => rowKey(r) === focus) ?? visible.find((r) => r.id === initial) ?? visible[0];
  const drawing = row && drawings.get(row.size);
  const at = row && rowKey(row);
  useEffect(() => {
    if (!group && at && (focus || initial)) {
      list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    }
  }, [at, focus, group, initial]);
  const blocked = disabled || !check || !snapshot?.data;
  const error = snapshot?.error;
  function verify() {
    check?.assertCurrent?.();
    snapshot?.data?.assertCurrent?.();
  }
  const start = (g?: Group, id?: string) => {
    include(id);
    tell('');
    select(g);
  };
  const other = row && row.size !== size;
  const action = row?.release?.gradePairs?.length
    ? 'grading'
    : row?.role === 'size'
      ? 'review DXF'
      : other
        ? 'open ' + row.size
        : row && verbs[row.role];
  if (group)
    return (
      <GroupEditor
        {...props}
        key={group}
        kind={group}
        candidates={group === 'grain' ? grains : pairs}
        sizes={sizes}
        rows={all}
        disabled={blocked}
        verify={verify}
        initialId={row?.id}
        single={single}
        applied={(n) => {
          select();
          tell(n + ' pieces changed · ' + size + ' · one undo');
          chooseSize('');
          show(undefined);
        }}
      />
    );
  return (
    <>
      <div
        data-production-survey={snapshot?.data ? 'ready' : error ? 'partial' : 'reading'}
        className='flex min-h-8 shrink-0 items-center gap-1 border-b border-borderColor px-1'
      >
        {sizes.length > 1 && (
          <Select
            native
            aria-label='Filter size'
            className='min-w-0 max-w-32 border-0 text-small [@media(any-pointer:coarse)]:min-h-11'
            value={filter}
            onChange={(e) => {
              chooseSize(e.target.value);
              show(undefined);
            }}
          >
            <option value=''>All sizes ({sizes.length})</option>
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s} · {all.filter((r) => r.size === s).length}
              </option>
            ))}
          </Select>
        )}
        <span className='mr-auto truncate px-1'>{visible.length} to review</span>
        {!!pairs.length && (
          <Command label='Group outlines' disabled={blocked} onClick={() => start('outlines')}>
            outlines {pairs.length}
          </Command>
        )}
        {!!grains.length && (
          <Command label='Group grainlines' disabled={blocked} onClick={() => start('grain')}>
            grain {grains.length}
          </Command>
        )}
      </div>
      {(message || !snapshot || error) && (
        <div
          className='flex max-h-24 shrink-0 items-center justify-between gap-1 overflow-auto border-b border-borderColor px-2 py-1'
          role='status'
        >
          {error ?? (!snapshot ? 'Checking sizes…' : message)}
          {error && <Command onClick={() => restart((n) => n + 1)}>retry</Command>}
        </div>
      )}
      <div className={split}>
        <div className={rail + ' sm:w-72'} ref={list} aria-label='Issues by piece'>
          {visible.map((r, i) => (
            <Button
              type='button'
              variant='surface'
              key={rowKey(r) + i}
              data-survey-role={r.role}
              data-piece-id={r.id}
              aria-pressed={row === r}
              className='flex h-auto min-h-11 w-full flex-col items-start justify-center gap-0 border-b border-hairline px-3 py-2 text-left text-small whitespace-normal aria-pressed:bg-highlightColor/10 aria-pressed:text-highlightColor'
              onClick={() => show(rowKey(r))}
            >
              <span className='max-w-full truncate'>
                {nameOf(drawings.get(r.size) ?? fixture, r.id)} · {r.size}
              </span>
              <span className='max-w-full break-words text-control'>
                {r.release && 'DXF · '}
                {r.title}
              </span>
            </Button>
          ))}
          {!visible.length && (
            <p className='p-3'>{!snapshot ? 'Checking…' : 'No open issues in this selection.'}</p>
          )}
        </div>
        {row && drawing?.pieces.some((p) => p.pieceId === row.id) && (
          <ProductionPaper
            key={rowKey(row)}
            fixture={drawing}
            id={row.id}
            paths={row.paths}
            highlightLocation
            finding={row.release}
            onGesture={() => {}}
          />
        )}
      </div>
      {row && (
        <footer className='flex max-h-[30%] shrink-0 flex-wrap items-center justify-between gap-2 overflow-auto border-t border-borderColor p-2'>
          <div className='min-w-0 flex-1 basis-52 break-words'>
            <p className='truncate text-labelColor' title={row.source}>
              {nameOf(drawing ?? fixture, row.id)} · {row.size} · {row.source}
            </p>
            <p>{row.detail}</p>
            {other && !canSwitch && row.role !== 'size' && (
              <p>Save placement before switching sizes.</p>
            )}
          </div>
          <Command
            disabled={
              disabled ||
              !check ||
              (!row.id && !row.release && row.role !== 'size') ||
              !!(other && !canSwitch && row.role !== 'size' && !row.release?.gradePairs?.length)
            }
            onClick={() => {
              try {
                verify();
                if (row.role === 'grain' && !other) start('grain', row.id);
                else open(row);
              } catch (e) {
                tell(reason(e));
              }
            }}
          >
            {action}
          </Command>
        </footer>
      )}
    </>
  );
}

type EditorProps = Props & {
  kind: Group;
  candidates: WorkItem[];
  rows: WorkItem[];
  sizes: string[];
  initialId?: string;
  single?: string;
  verify: () => void;
  applied: (count: number) => void;
};
function GroupEditor({
  fixture,
  base,
  edits,
  kind,
  candidates,
  rows,
  sizes,
  initialId,
  single,
  prepare,
  commit,
  verify,
  select,
  disabled,
  applied,
  tolerance,
  skipped,
}: EditorProps) {
  const grainMode = kind === 'grain';
  const [mode, pick] = useState<GroupChoice['mode'] | undefined>(grainMode ? 'grain' : undefined);
  const [value, enter] = useState('');
  const [selected, choose] = useState<string[]>(single ? [single] : []);
  const [active, focus] = useState(initialId);
  const [result, preview] = useState<GroupPlan>();
  const [error, warn] = useState('');
  const [before, compare] = useState(false);
  const [approved, approve] = useState(false);
  const [witness, measure] = useState<import('./fixture').ShirtPoint>();
  const size = fixture.projection.sizeToken;
  const name = (key: string) => nameOf(fixture, key);
  const items = useMemo(
    () =>
      candidates.map((r) => {
        let exception = groupException(fixture, edits, r.id, grainMode);
        if (!exception && !grainMode) {
          try {
            const { modes } = pairOptions(base, fixture, r.id, edits[r.id]);
            if (!modes.length || (mode && mode !== 'grain' && !modes.includes(mode)))
              exception = 'Review individually';
          } catch (e) {
            exception = reason(e);
          }
        }
        return { id: r.id, exception };
      }),
    [fixture, base, edits, mode, grainMode, candidates],
  );
  const selectable = items.filter((r) => !r.exception).map((r) => r.id);
  const chosen = selectable.filter((id) => selected.includes(id));
  const valid = result?.original === fixture && result.edits === edits ? result : undefined;
  const needsConsent = valid?.changes.some((c) => c.linked) && !approved;
  const list = valid ? valid.changes : items;
  const id = list.find((r) => r.id === active)?.id ?? list[0]?.id;
  const shown = valid && !before ? valid.preview : fixture;
  const affected = valid?.changes.find((c) => c.id === id);
  const detail = useMemo(() => {
    if (!id || !valid || before) return;
    const layers = layersFor(shown, id),
      prior = layersFor(fixture, id);
    return {
      gauge: grainMode ? undefined : pairGauge(layers, undefined, witness),
      notches: pairNotches(layers, prior),
      measure,
    };
  }, [valid, id, shown, fixture, grainMode, before, witness]);
  const links = useMemo(
    () =>
      !valid
        ? []
        : Array.from(
            new Map(
              valid.changes.flatMap((c) =>
                checkMarkSeams(valid.preview, c.id, tolerance, skipped).map(
                  (r) => [r.id, r] as const,
                ),
              ),
            ).values(),
          ),
    [valid, tolerance.limit, tolerance.unit, skipped],
  );
  const amount = Number(value.trim().replace(',', '.'));
  const complete =
    !!mode &&
    (mode === 'zero' ||
      (!!value.trim() &&
        Number.isFinite(amount) &&
        (grainMode ? amount >= 0 && amount < 360 : amount >= 0.1 && amount <= 100)));
  const excluded = items.length - selectable.length;
  function run() {
    if (!chosen.length || !mode || !complete || disabled) return;
    try {
      verify();
      const plan = prepare(
        chosen,
        mode === 'grain' ? { mode, angle: amount } : { mode, mm: mode === 'zero' ? 0 : amount },
      );
      warn('');
      compare(false);
      measure(undefined);
      approve(false);
      preview(plan);
    } catch (e) {
      warn(reason(e));
    }
  }
  function apply() {
    if (!valid || disabled || before || needsConsent) return;
    try {
      verify();
      commit(valid);
      applied(valid.changes.length);
    } catch (e) {
      warn(reason(e));
    }
  }
  const change = (v: string) => {
    enter(v);
    warn('');
  };
  const all = chosen.length === selectable.length;
  return (
    <>
      <div
        data-production-group={valid ? 'preview' : 'select'}
        className='flex shrink-0 items-center justify-between gap-1 border-b border-borderColor px-1'
      >
        <Command
          onClick={() => {
            if (valid) {
              preview(undefined);
              warn('');
            } else select();
          }}
        >
          {valid ? '← selection' : '← all'}
        </Command>
        <span className='truncate'>
          {valid ? 'Preview' : grainMode ? 'Grainline' : 'Stitch & cut'} · {size} ·{' '}
          {valid ? valid.changes.length : chosen.length + '/' + items.length}
        </span>
        {valid ? (
          <Command pressed={before} label='Compare original' onClick={() => compare(!before)}>
            {before ? 'show result' : 'original'}
          </Command>
        ) : (
          <Command
            disabled={!selectable.length}
            label='Select all eligible pieces'
            onClick={() => {
              choose(all ? [] : selectable);
              warn('');
            }}
          >
            {all ? 'clear' : 'select all'}
          </Command>
        )}
      </div>
      <div className={split}>
        <div className={rail + ' sm:w-64'}>
          {list.map((r) => (
            <div
              key={r.id}
              className={
                'flex min-h-11 items-center gap-1 border-b border-hairline px-1 ' +
                (r.id === id ? 'bg-highlightColor/10 text-highlightColor' : '')
              }
            >
              {'exception' in r && (
                <Button
                  type='button'
                  variant='surface'
                  aria-label={'Include ' + name(r.id)}
                  aria-pressed={chosen.includes(r.id)}
                  disabled={!!r.exception}
                  className='min-h-11 min-w-11 px-1'
                  onClick={() => {
                    choose(
                      chosen.includes(r.id) ? chosen.filter((k) => k !== r.id) : [...chosen, r.id],
                    );
                    focus(r.id);
                    warn('');
                  }}
                >
                  <span
                    aria-hidden='true'
                    className='flex size-4 items-center justify-center border border-current'
                  >
                    {chosen.includes(r.id) && <span className='size-2.5 bg-current' />}
                  </span>
                </Button>
              )}
              <Button
                variant='surface'
                type='button'
                className='flex h-auto min-h-11 min-w-0 flex-1 flex-col items-start justify-center px-2 py-1 text-left text-small whitespace-normal'
                onClick={() => {
                  measure(undefined);
                  focus(r.id);
                }}
              >
                <span className='max-w-full truncate'>{name(r.id)}</span>
                {'exception' in r ? (
                  r.exception
                ) : (
                  <span className='text-control'>
                    {r.mirror ? 'Mirror · ' : r.linked ? 'Linked · ' : ''}
                    {grainMode && r.angle != null ? r.angle + '° · ' : ''}
                    {r.marks} notches{r.moved ? ' · ' + r.moved + ' moved' : ''}
                  </span>
                )}
              </Button>
            </div>
          ))}
        </div>
        {id && (
          <ProductionPaper
            key={id}
            fixture={shown}
            id={id}
            pair={grainMode ? undefined : detail}
            highlightGrain={grainMode && !!valid && !before}
            onGesture={() => {}}
          />
        )}
      </div>
      <footer className='flex max-h-[42%] shrink-0 flex-col gap-1 overflow-y-auto border-t border-borderColor p-2'>
        {error && (
          <p className='break-words text-error' role='alert'>
            {error}
          </p>
        )}
        {!valid && !!excluded && <p>{excluded} unavailable · review separately</p>}
        {valid ? (
          <div className='flex flex-wrap items-center justify-between gap-1'>
            <div className='min-w-0 flex-1 basis-52'>
              <p>
                {before
                  ? 'Original'
                  : grainMode
                    ? 'Grain · ' + amount + '°'
                    : mode === 'zero'
                      ? 'No allowance'
                      : (mode === 'inside' ? 'Stitch inside · ' : 'Cut outside · ') +
                        amount +
                        ' mm'}{' '}
                · {size} only
              </p>
              {affected && (
                <p>
                  {name(affected.id)} · {affected.moved} notches moved
                </p>
              )}
              {valid.changes.some((c) => c.linked) && (
                <label className='flex min-h-11 cursor-pointer items-center gap-2'>
                  <CheckboxCommon
                    cell
                    aria-label='Include linked pieces'
                    className='h-11 w-11 shrink-0'
                    checked={approved}
                    onChange={approve}
                  />
                  Include linked pieces ·{' '}
                  {valid.changes
                    .filter((c) => c.linked)
                    .map((c) => name(c.id))
                    .join(', ')}
                </label>
              )}
              {!!links.length && (
                <details>
                  <summary className='cursor-pointer py-2 [@media(any-pointer:coarse)]:min-h-11 [@media(any-pointer:coarse)]:py-3'>
                    {links.length} seams · {links.filter((r) => r.issue).length} to review
                  </summary>
                  {links.map((s) => (
                    <p key={s.id}>
                      {s.name} · {s.pairs} pairs · {s.issue ?? 'OK'}
                    </p>
                  ))}
                </details>
              )}
              {valid.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
              {sizes.length > 1 && (
                <p>
                  Unchanged ·{' '}
                  {sizes
                    .filter((s) => s !== size)
                    .map((s) => s + ' (' + rows.filter((r) => r.size === s).length + ')')
                    .join(' · ')}
                </p>
              )}
            </div>
            <Command
              main
              disabled={disabled || before || needsConsent}
              label='Apply group'
              onClick={apply}
            >
              apply {valid.changes.length}
            </Command>
          </div>
        ) : (
          <>
            <div className='flex flex-wrap items-center gap-1'>
              {grainMode ? (
                <>
                  {[90, 0].map((a) => (
                    <Command
                      key={a}
                      pressed={value === String(a)}
                      onClick={() => change(String(a))}
                    >
                      {a === 90 ? '↑ vertical' : '→ horizontal'}
                    </Command>
                  ))}
                </>
              ) : (
                (['outside', 'inside', 'zero'] as const).map((m) => (
                  <Command
                    key={m}
                    pressed={mode === m}
                    onClick={() => {
                      pick(m);
                      warn('');
                    }}
                  >
                    {{ outside: 'keep stitch', inside: 'keep cut', zero: '0 mm' }[m]}
                  </Command>
                ))
              )}
            </div>
            <div className='flex flex-wrap items-center gap-1'>
              {mode !== 'zero' && (
                <label className='flex min-w-0 items-center gap-1'>
                  {grainMode
                    ? 'Angle °'
                    : mode === 'outside'
                      ? 'Cut out · mm'
                      : mode === 'inside'
                        ? 'Stitch in · mm'
                        : 'Allowance · mm'}
                  <Input
                    className='w-20 text-small [@media(any-pointer:coarse)]:min-h-11'
                    aria-label='Group value'
                    inputMode='decimal'
                    value={value}
                    onChange={(e) => change(e.target.value)}
                  />
                </label>
              )}
              {mode === 'zero' && <span>Cut and stitch coincide</span>}
              <div className='ml-auto'>
                <Command
                  main
                  label='Preview group'
                  disabled={!chosen.length || !complete || disabled}
                  onClick={run}
                >
                  preview
                </Command>
              </div>
            </div>
          </>
        )}
      </footer>
    </>
  );
}

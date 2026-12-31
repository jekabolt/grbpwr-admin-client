import { useLayoutEffect, useRef, useState } from 'react';
import { Button, DataTable, Input, Select, ViewSwitch } from 'ui';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { type PieceGrading, readPieceGrading } from './operations';
import { signed, strip, gradeShift } from './panels';
import { gridLabel } from './height-grid';
import { pieceSeams } from './pairs';
import { pieceTitle, seamTitle } from './seam-board';
import { RuleSetFiles } from './rule-set-files';
import { saveGradeSheet } from './document';
import {
  assignmentKey,
  compareSavedVersions,
  ruleKey,
  type RuleAssignment,
  type CatalogRule,
} from './rule-catalog';
import {
  assignmentOf,
  catalogOf,
  detachRule,
  previewRule,
  ruleDifferences,
  saveRuleVersion,
  type RulePlan,
} from './rule-library';
import type { GradeStack } from './stack';

type Session = { rule: CatalogRule; version: number };
type Review = { plan: RulePlan; mode: 'link' | 'copy' | 'update'; decisions: Map<string, boolean> };
const coords = (p: { x: number; y: number }) => signed(p.x) + ' / ' + signed(p.y);
const row = 'flex flex-wrap items-center gap-1 border-b border-hairline py-1';

function VersionComparison({
  rule,
  version,
  linked,
}: {
  rule: CatalogRule;
  version: number;
  linked?: number;
}) {
  const [pair, setPair] = useState<[number, number]>(() => {
    if (version === 1) return [1, rule.versions.length];
    return [linked && linked < version ? linked : version - 1, version];
  });
  const [xy, setXY] = useState(false);
  const [from, to] = pair.map((n) => rule.versions[n - 1]);
  const { sameBase, rows } = compareSavedVersions(from, to);
  const separate = xy || !sameBase;
  const base = (v: typeof from) => gridLabel(v, v.base);
  const value = (p?: (typeof from.offsets)[number]) => {
    if (!p) return '—';
    if (!xy) {
      const shift = gradeShift({ x: 0, y: 0 }, p);
      return shift === '—' ? '0 mm' : shift;
    }
    return [p.x, p.y].map((n) => String(Number(n.toFixed(7)))).join(' / ');
  };
  return (
    <div data-rule-versions='' className='flex min-h-0 min-w-0 flex-col px-2 pb-2'>
      <div className='flex flex-wrap items-center gap-1 py-1'>
        {pair.map((v, i) => (
          <Select
            key={i}
            native
            className='min-w-0 flex-1'
            aria-label={i ? 'To version' : 'From version'}
            value={v}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (pair[1 - i] === next) setPair([pair[1], pair[0]]);
              else setPair(i ? [pair[0], next] : [next, pair[1]]);
            }}
          >
            {rule.versions.map((_, n) => (
              <option key={n} value={n + 1}>
                {i ? 'To' : 'From'} v{n + 1}
              </option>
            ))}
          </Select>
        ))}
        {!!rows.length && (
          <Button
            type='button'
            size='xs'
            variant={xy ? 'main' : 'secondary'}
            aria-pressed={xy}
            onClick={() => setXY(!xy)}
          >
            X/Y
          </Button>
        )}
      </div>
      <div className='min-h-0 overflow-auto overscroll-contain'>
        {!sameBase && (
          <p className='pb-2 text-labelColor'>Different bases. Each column uses its own base.</p>
        )}
        {!rows.length ? (
          <p className='py-2'>Same offsets from {base(from)}</p>
        ) : (
          <DataTable
            stickyHeader
            className='table-fixed tabular-nums [overflow-wrap:anywhere] [&_td]:py-2'
          >
            <caption className='sr-only'>Saved versions of {rule.name}</caption>
            <thead>
              <tr>
                <th data-align='left' className='w-1/4'>
                  Size
                </th>
                {separate ? (
                  pair.map((v, i) => (
                    <th data-align='left' key={v}>
                      v{v} · {base(i ? to : from)}
                      {xy && <span className='block'>X / Y mm</span>}
                    </th>
                  ))
                ) : (
                  <th data-align='left'>Change · Base {base(from)}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ size, a, b, first, second, comparable }) => {
                const differentHeight = first && second && first !== second;
                return (
                  <tr key={size} data-version-size={size}>
                    <td data-align='left' className='font-semibold'>
                      {differentHeight ? size : first ?? second}
                    </td>
                    {separate ? (
                      <>
                        <td data-align='left'>
                          {differentHeight && <b className='block'>{first}</b>}
                          {value(a)}
                        </td>
                        <td data-align='left' className='text-highlightColor'>
                          {differentHeight && <b className='block'>{second}</b>}
                          {value(b)}
                        </td>
                      </>
                    ) : (
                      <td data-align='left'>
                        {!a ? (
                          'Added'
                        ) : !b ? (
                          'Removed'
                        ) : !comparable ? (
                          <span>
                            v{pair[0]} · {first}
                            <br />v{pair[1]} · {second}
                          </span>
                        ) : (
                          gradeShift(a, b)
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </div>
    </div>
  );
}

function description(model: PieceGrading, a: RuleAssignment) {
  try {
    const piece =
      a.pieceId === model.sheet.pieceId
        ? model
        : readPieceGrading(model.fixture, model.workspace, a.pieceId);
    const rule = assignmentOf(piece, a.point)!.rule;
    const offsets = ruleDifferences(piece, a.point, rule.versions[a.version - 1]);
    const local = offsets.filter((c) => c.local).map((c) => gridLabel(piece.sheet, c.size));
    return (
      offsets.map((c) => gridLabel(piece.sheet, c.size)).join(' ') +
      (local.length ? ' · LOCAL ' + local.join(', ') : '')
    );
  } catch (e) {
    return e instanceof Error ? e.message : 'Check point';
  }
}

export function RuleLibrary({
  model,
  point,
  edit,
  visible,
  stack,
  review,
  onReview,
  save,
  run,
}: {
  model: PieceGrading;
  point: string;
  edit: boolean;
  visible: readonly string[];
  stack?: GradeStack;
  review?: Review;
  onReview: (next?: Review) => void;
  save: (next: WorkspacePatternGeometry) => void;
  run: (action: () => void) => void;
}) {
  const library = catalogOf(model);
  const current = assignmentOf(model, point);
  const [selection, select] = useState<Session | undefined>(() =>
    current ? { rule: current.rule, version: current.target.version } : undefined,
  );
  const [form, setForm] = useState<'new' | 'append' | 'files'>();
  const [filter, setFilter] = useState('');
  const [comparing, setComparing] = useState(false);
  const [xy, setXY] = useState(false);
  const [name, setName] = useState('');
  const [garment, setGarment] = useState('');
  const [releasing, setReleasing] = useState<RuleAssignment>();
  const list = useRef<HTMLDivElement>(null);
  const position = useRef(0);
  const detail = useRef<HTMLDivElement>(null);
  const previous = useRef(0);
  const rule = selection?.rule;
  const version = selection?.version ?? 1;
  const members = rule ? library.assignments.filter((a) => a.rule === ruleKey(rule)) : [];
  const links = members.filter((a) => a.mode === 'link');
  const target = { pieceId: model.sheet.pieceId, point };
  const title = (id: string) => pieceTitle(model.fixture, id);
  const from = title(target.pieceId) + ' · ' + point;
  const results = library.rules.filter((r) =>
    (r.name + ' ' + r.garment).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = position.current;
    if (detail.current) detail.current.scrollTop = previous.current;
  }, [!!review, form, rule, releasing, comparing]);
  function compare(
    mode: Review['mode'],
    targets: (typeof target)[],
    decisions = new Map<string, boolean>(),
  ) {
    if (!rule) return;
    run(() => {
      const plan = previewRule(model, rule, version, targets, mode, decisions, stack);
      onReview({ plan, mode, decisions });
    });
  }
  function back() {
    run(() => {
      if (comparing) setComparing(false);
      else if (review) onReview();
      else if (releasing) setReleasing(undefined);
      else if (form) setForm(undefined);
      else {
        select(undefined);
        previous.current = 0;
      }
    });
  }
  const actions = review?.plan.preview;
  const pieces = new Set([
    ...(actions ? [actions, ...(actions.others ?? [])].flatMap((a) => a.pieces) : []),
  ]);
  const seams = [
    ...new Set([...pieces].flatMap((id) => pieceSeams(model.fixture, id).map(seamTitle))),
  ];
  const browse = !form && !releasing && !review;
  const chooser = (
    <div
      ref={list}
      data-library-list=''
      onScroll={(e) => {
        position.current = e.currentTarget.scrollTop;
      }}
      className='min-w-0 overflow-y-auto overscroll-contain px-2 pb-2'
    >
      <div className={row}>
        <Input
          className='min-w-0 flex-1'
          aria-label='Filter grading rules'
          placeholder='Name or garment'
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            position.current = 0;
          }}
        />
        {edit && (
          <Button
            size='xs'
            type='button'
            variant='secondary'
            onClick={() => {
              setForm('new');
              setComparing(false);
              select(undefined);
            }}
          >
            NEW RULE
          </Button>
        )}
      </div>
      {!results.length && (
        <div className='py-2 text-labelColor'>
          {library.rules.length ? 'No matching rules.' : 'No saved rules in this project.'}
        </div>
      )}
      {results.map((r) => {
        const key = ruleKey(r);
        const n = library.assignments.filter((a) => a.rule === key).length;
        return (
          <Button
            key={key}
            size='xs'
            type='button'
            variant='surface'
            aria-pressed={r === rule}
            className='w-full justify-between'
            onClick={() => {
              previous.current = 0;
              setComparing(false);
              select({ rule: r, version: r.versions.length });
            }}
          >
            <span className='min-w-0 truncate'>
              {r.garment} · {r.name}
            </span>
            <span className='ml-2 shrink-0 text-labelColor'>
              v{r.versions.length} · {n}
            </span>
          </Button>
        );
      })}
    </div>
  );
  return (
    <div
      data-grade-library=''
      className='grade-matrix flex min-h-0 min-w-0 flex-col overflow-hidden bg-bgColor'
    >
      <div className={strip}>
        {(rule || form) && (
          <Button size='xs' type='button' variant='secondary' onClick={back}>
            BACK
          </Button>
        )}
        <b className='min-w-0 truncate'>
          {review
            ? 'REVIEW · ' + review.mode.toUpperCase()
            : form === 'files'
              ? 'RULE SETS'
              : form
                ? 'FROM ' + from
                : rule
                  ? rule.name
                  : 'RULE LIBRARY'}
        </b>
        {!rule && browse && (
          <Button
            size='xs'
            variant='secondary'
            type='button'
            className='ml-auto'
            onClick={() => setForm('files')}
          >
            RULE SETS
          </Button>
        )}
        {rule && browse && !comparing && (
          <Select
            native
            className='ml-auto w-auto'
            aria-label='Rule version'
            value={version}
            onChange={(e) => select({ rule, version: Number(e.target.value) })}
          >
            {rule.versions.map((v, i) => (
              <option value={i + 1} key={i}>
                v{i + 1} · {gridLabel(v, v.base)}
              </option>
            ))}
          </Select>
        )}
      </div>
      {form === 'files' ? (
        <RuleSetFiles
          library={library}
          edit={edit}
          accept={(catalog) =>
            run(() => {
              const state = saveGradeSheet(model.workspace, model.sheet);
              save({ ...state, grading: { ...state.grading!, library: catalog } });
            })
          }
        />
      ) : form ? (
        <div className='min-h-0 overflow-auto px-2 pb-2'>
          {form === 'new' ? (
            <div className={row}>
              <Input
                className='min-w-0 flex-1 basis-32'
                aria-label='Rule name'
                placeholder='Rule name'
                maxLength={96}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                className='min-w-0 flex-1 basis-32'
                aria-label='Garment type'
                placeholder='Garment type'
                maxLength={96}
                value={garment}
                onChange={(e) => setGarment(e.target.value)}
              />
            </div>
          ) : (
            <p>
              {rule?.garment} · {rule?.name} · v{(rule?.versions.length ?? 0) + 1}. Existing links
              keep their versions.
            </p>
          )}
          <Button
            type='button'
            size='xs'
            className='mt-2'
            disabled={form === 'new' && (!name.trim() || !garment.trim())}
            onClick={() =>
              run(() =>
                save(
                  saveRuleVersion(
                    model,
                    point,
                    rule?.name ?? name,
                    rule?.garment ?? garment,
                    form === 'append',
                  ),
                ),
              )
            }
          >
            {form === 'append' ? 'SAVE VERSION' : current ? 'SAVE RULE' : 'SAVE & LINK'}
          </Button>
        </div>
      ) : releasing ? (
        <div className='min-h-0 overflow-auto p-2'>
          <p>
            {title(releasing.pieceId)} · {releasing.point} · Keep current values and remove the
            assignment?
          </p>
          <Button
            type='button'
            size='xs'
            onClick={() => run(() => save(detachRule(model, releasing)))}
          >
            DETACH RULE
          </Button>
        </div>
      ) : review ? (
        <div className='min-h-0 overflow-auto overscroll-contain px-2 pb-2'>
          <div className={row}>
            <b>
              {rule?.name} · v{version}
            </b>{' '}
            {review.plan.rows.length === 1 ? '1 point' : review.plan.rows.length + ' points'}
            <Button
              className='ml-auto'
              size='xs'
              type='button'
              variant='secondary'
              aria-pressed={xy}
              onClick={() => setXY(!xy)}
            >
              X/Y
            </Button>
          </div>
          {review.plan.rows.map(({ target: t, cells }) => (
            <div key={assignmentKey(t)}>
              <div className='pt-2'>
                <b>
                  {title(t.pieceId)} · {t.point}
                </b>{' '}
                · {t.mode.toUpperCase()}
              </div>
              {!cells.some((c) => c.changed) && <div className='text-labelColor'>Values match</div>}
              {cells
                .filter((c) => c.changed)
                .map((c) => {
                  const keep = review.decisions.get(c.key) ?? c.keep;
                  return (
                    <div key={c.size} className={row + ' tabular-nums'} data-rule-size={c.size}>
                      <b className='min-w-6'>{gridLabel(model.sheet, c.size)}</b>
                      {!visible.includes(c.size) && (
                        <span className='text-labelColor'>(hidden)</span>
                      )}
                      {c.locked
                        ? 'Locked · unchanged'
                        : keep && review.mode === 'update'
                          ? xy
                            ? coords(c.value) + ' mm · unchanged'
                            : 'Unchanged'
                          : xy
                            ? coords(c.value) + ' → ' + coords(c.next) + ' mm'
                            : gradeShift(c.value, c.next)}
                      {!c.locked && review.mode === 'update' && c.local && (
                        <ViewSwitch
                          label={'Exception ' + title(t.pieceId) + ' ' + t.point + ' ' + c.size}
                          value={keep ? 'keep' : 'use'}
                          options={[
                            { value: 'keep', label: 'KEEP LOCAL' },
                            { value: 'use', label: 'USE RULE' },
                          ]}
                          onChange={(v) =>
                            compare(
                              'update',
                              review.plan.rows.map((r) => r.target),
                              new Map(review.decisions).set(c.key, v === 'keep'),
                            )
                          }
                        />
                      )}
                    </div>
                  );
                })}
            </div>
          ))}
          {seams.length > 0 && (
            <div className='mt-2 break-words text-labelColor'>Check seams · {seams.join(', ')}</div>
          )}
          {actions?.dependencies?.locals.map((d) => (
            <div key={JSON.stringify(d)}>
              Local · {title(d.pieceId)} · {d.point} · {gridLabel(model.sheet, d.size)}
            </div>
          ))}
        </div>
      ) : (
        <div className='grade-library-body min-h-0 flex-1' data-detail={!!rule}>
          {chooser}
          {rule && comparing && (
            <VersionComparison
              rule={rule}
              version={version}
              linked={
                current?.rule === rule && current.target.mode === 'link'
                  ? current.target.version
                  : undefined
              }
            />
          )}
          {rule && !comparing && (
            <div
              ref={detail}
              onScroll={(e) => {
                previous.current = e.currentTarget.scrollTop;
              }}
              className='min-w-0 overflow-auto overscroll-contain px-2 pb-2'
            >
              <div className='flex flex-wrap items-center gap-1 text-labelColor'>
                <span className='min-w-0 flex-1 break-words'>
                  {rule.garment} · FROM{' '}
                  {gridLabel(rule.versions[version - 1], rule.versions[version - 1].base)}
                </span>
                {rule.versions.length > 1 && (
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() => setComparing(true)}
                  >
                    COMPARE
                  </Button>
                )}
                <Button
                  className='ml-auto'
                  size='xs'
                  type='button'
                  variant='secondary'
                  aria-pressed={xy}
                  onClick={() => setXY(!xy)}
                >
                  X/Y
                </Button>
              </div>
              {edit && (
                <div className={row}>
                  {!current && (
                    <>
                      <Button type='button' size='xs' onClick={() => compare('link', [target])}>
                        LINK {point}
                      </Button>
                      <Button
                        type='button'
                        size='xs'
                        variant='secondary'
                        onClick={() => compare('copy', [target])}
                      >
                        COPY TO {point}
                      </Button>
                    </>
                  )}
                  {links.length > 1 && (
                    <Button
                      size='xs'
                      type='button'
                      variant='secondary'
                      onClick={() => compare('update', links)}
                    >
                      REVIEW ALL · {links.length}
                    </Button>
                  )}
                  <Button
                    size='xs'
                    type='button'
                    variant='secondary'
                    onClick={() => setForm('append')}
                  >
                    VERSION FROM {point}
                  </Button>
                </div>
              )}
              <div className='flex flex-wrap gap-x-4 gap-y-1 py-2 tabular-nums'>
                {rule.versions[version - 1].offsets.map((p) => (
                  <span key={p.size}>
                    <b>{gridLabel(rule.versions[version - 1], p.size)}</b>{' '}
                    {xy ? coords(p) + ' mm' : gradeShift({ x: 0, y: 0 }, p)}
                  </span>
                ))}
              </div>
              <b>ASSIGNED · {members.length}</b>
              {members.map((a) => (
                <div key={assignmentKey(a)} className={row}>
                  <span>
                    {title(a.pieceId)} · {a.point} · {a.mode.toUpperCase()} v{a.version}
                  </span>
                  <span className='w-full break-words text-labelColor'>
                    {description(model, a)}
                  </span>
                  {edit && (
                    <>
                      {a.mode === 'link' && (
                        <Button
                          size='xs'
                          type='button'
                          variant='secondary'
                          aria-label={'Review ' + title(a.pieceId) + ' ' + a.point}
                          onClick={() => compare('update', [a])}
                        >
                          REVIEW
                        </Button>
                      )}
                      <Button
                        size='xs'
                        type='button'
                        variant='secondary'
                        aria-label={'Detach ' + title(a.pieceId) + ' ' + a.point}
                        onClick={() => setReleasing(a)}
                      >
                        DETACH
                      </Button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
export type RuleReview = Review;

import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Input, Select, ViewSwitch } from 'ui';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { type PieceGrading, readPieceGrading } from './operations';
import { signed, strip } from './panels';
import { gridLabel } from './height-grid';
import { pieceSeams } from './pairs';
import { RuleSetFiles } from './rule-set-files';
import { saveGradeSheet } from './document';
import { assignmentKey, ruleKey, type RuleAssignment, type CatalogRule } from './rule-catalog';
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

function shift(from: { x: number; y: number }, to: { x: number; y: number }) {
  const x = to.x - from.x,
    y = to.y - from.y;
  if (Math.hypot(x, y) <= 1e-6) return '—';
  const amount = (n: number) =>
    Math.abs(n) < 0.005 ? '<0.005' : signed(Math.abs(n)).replace(/^\+/, '');
  return (
    [
      Math.abs(x) > 5e-7 && (x > 0 ? 'RIGHT ' : 'LEFT ') + amount(x),
      Math.abs(y) > 5e-7 && (y > 0 ? 'UP ' : 'DOWN ') + amount(y),
    ]
      .filter(Boolean)
      .join(' · ') + ' mm'
  );
}

export function RuleLibrary({
  model,
  point,
  edit,
  stack,
  review,
  onReview,
  save,
  run,
}: {
  model: PieceGrading;
  point: string;
  edit: boolean;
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
  const from = target.pieceId + ' / ' + point;
  const results = library.rules.filter((r) =>
    (r.name + ' ' + r.garment).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = position.current;
    if (detail.current) detail.current.scrollTop = previous.current;
  }, [!!review, form, rule, releasing]);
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
      if (review) onReview();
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
    ...new Set(
      [...pieces].flatMap((id) =>
        pieceSeams(model.fixture, id).map((s) => s.operationNumber + ' · ' + s.name),
      ),
    ),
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
        {rule && browse && (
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
            {releasing.pieceId} / {releasing.point} · Keep current values and remove the assignment?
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
                  {t.pieceId} / {t.point}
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
                      <b>{gridLabel(model.sheet, c.size)}</b>{' '}
                      {xy
                        ? coords(c.value) + ' → ' + coords(c.next) + ' mm'
                        : shift(c.value, c.next)}
                      {c.locked
                        ? ' · LOCKED · KEEP'
                        : review.mode === 'update' &&
                          c.local && (
                            <ViewSwitch
                              label={'Exception ' + t.pieceId + ' ' + t.point + ' ' + c.size}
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
          {pieces.size > 0 && (
            <div className='mt-2 break-words'>CUT · {[...pieces].join(', ')}</div>
          )}
          {seams.length > 0 && (
            <div className='break-words text-labelColor'>CHECK SEAMS · {seams.join(', ')}</div>
          )}
          {actions?.dependencies?.locals.map((d) => (
            <div key={JSON.stringify(d)}>
              LOCAL · {d.pieceId} / {d.point} / {d.size}
            </div>
          ))}
        </div>
      ) : (
        <div className='grade-library-body min-h-0 flex-1' data-detail={!!rule}>
          {chooser}
          {rule && (
            <div
              ref={detail}
              onScroll={(e) => {
                previous.current = e.currentTarget.scrollTop;
              }}
              className='min-w-0 overflow-auto overscroll-contain px-2 pb-2'
            >
              <div className='flex items-center gap-1 text-labelColor'>
                {rule.garment} · FROM{' '}
                {gridLabel(rule.versions[version - 1], rule.versions[version - 1].base)}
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
                    {xy ? coords(p) + ' mm' : shift({ x: 0, y: 0 }, p)}
                  </span>
                ))}
              </div>
              <b>ASSIGNED · {members.length}</b>
              {members.map((a) => (
                <div key={assignmentKey(a)} className={row}>
                  <span>
                    {a.pieceId} / {a.point} · {a.mode.toUpperCase()} v{a.version}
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
                          aria-label={'Review ' + a.pieceId + ' ' + a.point}
                          onClick={() => compare('update', [a])}
                        >
                          REVIEW
                        </Button>
                      )}
                      <Button
                        size='xs'
                        type='button'
                        variant='secondary'
                        aria-label={'Detach ' + a.pieceId + ' ' + a.point}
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

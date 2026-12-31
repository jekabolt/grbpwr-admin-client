import { useLayoutEffect, useMemo, useState } from 'react';
import { RepairControls } from './desk-repair-view';
import { repairTarget, tryRepair, placeOnCut, type RepairTrial } from './desk-repair';
import type { ContourOperation } from './contour-session';
import { contourFindingPaths } from './production-issue';
import { useProductionCheck } from './use-production-check';
import { Select } from 'ui';
import type { ShirtDxfSource } from './export-project';
import { Command } from './contour-controls';
import { v4 as uuid } from 'uuid';
import { linkedFindings, type LinkedFinding } from './desk-links';
import { namedSeam, seamHeadline } from './contour-pair';
import { ruleValues } from './desk-rules';
import { matchPeer } from './studio-solve';
import { stageDesk } from './contour-session';
import { reviewContour, coords } from './contour-review';
import type { FitProps } from './desk-fit-view';
import { seeSeam } from './desk-fit';
import { inspectPattern, checkDxf } from './studio-check';
export function CheckBoard({
  state,
  active,
  selected,
  balance,
  cancelFitting,
  preview,
  skipped,
  tolerance,
  name,
  canvas,
  close,
  keep,
  source,
  grades,
  onDrawing,
  editAt,
}: Omit<FitProps, 'initial'> & {
  source?: ShirtDxfSource;
  grades?: (size?: string, issue?: import('./production-issue').ProductionIssue) => void;
  onDrawing?: (id: string) => void;
  editAt?: (id: string, at: import('./fixture').ShirtPoint) => void;
  balance?: (id: string) => void;
  preview?: boolean;
}) {
  const f = state.plan.candidate;
  const checks = useMemo(
    () => inspectPattern(state.plan, skipped, tolerance),
    [state.plan, skipped, tolerance],
  );
  const linked = useMemo(() => {
    if (!state.past.length) return [];
    const diff = reviewContour(state.source, f, active, skipped, tolerance);
    return linkedFindings(state.plan, diff, checks, skipped, (s) =>
      seamHeadline(namedSeam(s, name)),
    );
  }, [state.plan, checks, active, skipped, tolerance, state.source]);
  const [all, setAll] = useState(false);
  const related = !!linked.length && !all;
  const report: LinkedFinding[] = related ? linked : checks;
  const [error, warn] = useState('');
  const [trial, setTrial] = useState<ReturnType<typeof matchPeer>>();
  const [cursor, setCursor] = useState(() =>
      selected
        ? Math.max(
            0,
            report.findIndex((r) => r.seam === selected),
          )
        : 0,
    ),
    [fit, reset] = useState(0);
  const [located, locate] = useState(false);
  const [repair, setRepair] = useState<RepairTrial>();
  function page(i: number) {
    setRepair(undefined);
    setDxf(undefined);
    locate(false);
    setCursor(i);
    setTrial(undefined);
    warn('');
  }
  const [dxf, setDxf] = useState<{ status: string; ok: boolean }>();
  const [showProduction, setShowProduction] = useState(false);
  useLayoutEffect(() => {
    // When Check is embedded in a fitting preview, FitBoard owns Escape.
    if (preview) return;
    cancelFitting.current = () => {
      if (repair) setRepair(undefined);
      else if (trial) setTrial(undefined);
      else if (showProduction) setShowProduction(false);
      else if (dxf) setDxf(undefined);
      else if (!error) return false;
      warn('');
      return true;
    };
    return () => {
      cancelFitting.current = undefined;
    };
  }, [cancelFitting, preview, repair, trial, showProduction, dxf, error]);
  const production = useProductionCheck(repair?.next.plan.candidate ?? f, source, !trial);
  const delivery = production.result;
  const blocked = delivery?.status === 'blocked' ? delivery.issue : undefined;
  const currentIssue = blocked && (!blocked.size || blocked.size === f.projection.sizeToken);
  const match = currentIssue
    ? checks.findIndex(
        (c) =>
          c.id === blocked.pieceId &&
          (blocked.code === 'notch'
            ? c.mark === blocked.mark
            : blocked.code === 'outline'
              ? c.title === 'Outline'
              : blocked.code === 'cut'
                ? c.title === 'Cut edge'
                : blocked.code === 'stitch'
                  ? c.title === 'Stitch line'
                  : true),
      )
    : -1;
  // Keep the jump to a piece even when there is no corresponding quick
  // repair for a gate diagnostic. Never use another notch as its target.
  const finding =
    match < 0 && currentIssue ? checks.findIndex((c) => c.id === blocked.pieceId) : match;
  const row = report[cursor] ?? report[0]!;
  const route = related ? row.route : undefined;
  const rules = state.plan.rules ?? [];
  const locked = rules.find((r) => r.spec.kind === 'ease' && r.spec.seam === row.seam);
  const [accepted, setAccepted] = useState<ReadonlySet<LinkedFinding>>(new Set());
  const pending = linked.filter((v) => v.level !== 'ok' && !accepted.has(v));
  const count = (level: string) => report.filter((r) => r.level === level).length;
  const id = f.pieces.some((p) => p.pieceId === row.id) ? row.id : f.pieces[0]!.pieceId;
  const focused = !repair && located && row === checks[finding] ? blocked : undefined;
  const productionPath =
    finding >= 0 && blocked?.pieceId === id && (showProduction || !!focused)
      ? contourFindingPaths(blocked)
      : undefined;
  const target = useMemo(() => {
    if (
      preview ||
      trial ||
      (!row.mark && !['Stitch line', 'Cut edge', 'Outline'].includes(row.title)) ||
      (focused && (match < 0 || !['notch', 'cut', 'outline', 'stitch'].includes(focused.code)))
    )
      return;
    try {
      return repairTarget(state, row);
    } catch {
      return;
    }
  }, [state, row, preview, trial, focused, match]);
  const anchor = target?.at ?? productionPath?.[0]?.[0] ?? row.paths?.[0]?.[0];
  const editHere =
    !preview &&
    !trial &&
    !repair &&
    editAt &&
    row.level === 'blocked' &&
    row.title === 'Outline' &&
    anchor;
  function attempt(op: ContourOperation) {
    if (!target) return;
    warn('');
    setDxf(undefined);
    setShowProduction(false);
    try {
      setRepair(tryRepair(state, target, op));
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e));
    }
  }
  const impact = useMemo(
    () => repair && inspectPattern(repair.next.plan, skipped, tolerance),
    [repair, skipped, tolerance],
  );
  const checked = (impact ?? checks).filter(
    (v) => v.seam && !v.noTarget && v.level === 'ok',
  ).length;
  const untargeted = (impact ?? checks).filter(
    (v) => v.seam && v.noTarget && !skipped.has(v.seam),
  ).length;
  const change = useMemo(() => {
    if (!row.seam || skipped.has(row.seam)) return;
    try {
      return seeSeam(trial?.next ?? state, id, row.seam, skipped, tolerance).change;
    } catch {
      return undefined;
    }
  }, [row, id, state, skipped, tolerance, trial]);
  return (
    <section data-fit-board='Check' className='flex min-h-0 flex-1 flex-col bg-bgColor text-small'>
      <header className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-1'>
        <Command label='Back' onClick={close}>
          ← back
        </Command>
        <span className='shrink-0'>
          {f.projection.sizeToken} ·{' '}
          {repair ? (
            'Preview · not applied'
          ) : (
            <>
              {count('blocked') > 0 && count('blocked') + ' blocked · '}
              {related ? pending.length : count('check')} to review
            </>
          )}
        </span>
        {!repair && linked.length > 0 && (
          <Command
            label={related ? 'Show all checks' : 'Show affected pieces'}
            onClick={() => {
              setAll(!all);
              page(0);
              warn('');
            }}
          >
            {related ? 'All checks' : 'Affected'}
          </Command>
        )}
        <div className='ml-auto' />
        {!repair && (
          <>
            {grades && <Command onClick={() => grades()}>Sizes</Command>}
            <Command
              disabled={!source || !!trial}
              label='Check DXF readback'
              onClick={() => {
                if (!source) return;
                try {
                  const n = checkDxf(f, source);
                  setDxf({
                    ok: true,
                    status:
                      'DXF · ' +
                      n +
                      ' cut outlines match · stitch lines, notches, grain and internal marks checked',
                  });
                } catch (e) {
                  setDxf({ ok: false, status: (e as Error).message });
                }
              }}
            >
              DXF
            </Command>
            <Command
              label='Check production DXF'
              disabled={!source || !!trial}
              onClick={() => {
                if (showProduction && delivery) production.retry();
                setShowProduction(true);
              }}
            >
              Production DXF{trial ? '' : blocked ? ' !' : delivery ? ' ✓' : '…'}
            </Command>
          </>
        )}
      </header>
      <div className='shrink-0 border-b border-borderColor px-2 py-1'>
        {f.seams.length
          ? checked + '/' + f.seams.length + ' seams within tolerance'
          : 'Assembly not checked · no seams'}
        {untargeted > 0 && ' · ' + untargeted + ' without ease target'}
      </div>
      <div data-check-select='' className='flex shrink-0 items-center border-b border-borderColor'>
        {repair ? (
          <span className='px-1 py-2'>
            {row.title} · {name(id)}
          </span>
        ) : (
          <>
            <Command
              label='Previous finding'
              onClick={() => page((cursor + report.length - 1) % report.length)}
            >
              ←
            </Command>
            <Select
              native
              className='min-w-0 flex-1 border-0 text-small'
              aria-label='Review item'
              value={cursor}
              onChange={(e) => page(Number(e.target.value))}
            >
              {report.map((r, i) => (
                <option key={i} value={i}>
                  {i + 1}/{report.length} · {r.title} · {name(r.id)}
                </option>
              ))}
            </Select>
            <Command label='Next finding' onClick={() => page((cursor + 1) % report.length)}>
              →
            </Command>
          </>
        )}
      </div>
      <div className='flex min-h-0 flex-1'>
        {canvas({
          id,
          companions: route ?? (row.peer ? [row.peer] : []),
          seamId: row.seam,
          change,
          canEdit: !preview && !trial && !repair && target?.kind !== 'notch',
          pick:
            target?.kind === 'notch' && !repair
              ? (p, unit) => {
                  try {
                    attempt(placeOnCut(target, p, unit));
                  } catch (e) {
                    warn(e instanceof Error ? e.message : String(e));
                  }
                }
              : undefined,
          source: state.source,
          fixture: repair?.next.plan.candidate ?? trial?.next.plan.candidate ?? f,
          active: true,
          fit,
          activate: () => {},
          interrupt: () => {},
          handles: (unit) => (
            <g
              fill='none'
              pointerEvents='none'
              stroke={
                !repair && (productionPath || row.level === 'blocked')
                  ? 'var(--color-error)'
                  : 'var(--color-highlightColor)'
              }
              strokeWidth={2 * unit}
            >
              {anchor && (
                <circle
                  data-finding-anchor=''
                  cx={anchor.x}
                  cy={-anchor.y}
                  r={unit * 3}
                  stroke='none'
                />
              )}
              {!trial &&
                (repair?.paths ?? productionPath ?? row.paths)?.map((p, i) =>
                  p.length === 1 ? (
                    <circle key={i} cx={p[0]!.x} cy={-p[0]!.y} r={8 * unit} />
                  ) : (
                    <polyline key={i} points={coords(p)} />
                  ),
                )}
            </g>
          ),
        })}
      </div>
      {target && (
        <RepairControls
          key={id + ':' + cursor + ':' + row.title}
          target={target}
          trial={repair}
          attempt={attempt}
          cancel={() => {
            setRepair(undefined);
            warn('');
          }}
        />
      )}
      {showProduction && !trial && !repair && (
        <div
          role={blocked ? 'alert' : 'status'}
          data-check-production=''
          className='flex max-h-24 shrink-0 justify-between overflow-y-auto border-t border-borderColor px-2'
        >
          <span className='min-w-0 break-words'>
            {blocked
              ? 'Production DXF · ' + blocked.detail
              : delivery
                ? 'Production DXF · size range passed file checks. Review assembly separately.'
                : 'Checking size range…'}
          </span>
          {finding >= 0 && (
            <Command
              onClick={() => {
                setAll(true);
                page(finding);
                locate(true);
                reset((n) => n + 1);
                setShowProduction(false);
              }}
            >
              show piece
            </Command>
          )}
          {blocked?.size &&
            grades &&
            blocked.size !== f.projection.sizeToken &&
            f.sizeOptions.includes(blocked.size) && (
              <Command onClick={() => grades(blocked.size, blocked)}>check {blocked.size}</Command>
            )}
          <Command label='Close production result' onClick={() => setShowProduction(false)}>
            ×
          </Command>
        </div>
      )}
      {dxf && (
        <div
          data-check-dxf=''
          role={dxf.ok ? 'status' : 'alert'}
          className='flex max-h-24 shrink-0 items-center justify-between overflow-y-auto border-t border-borderColor px-2'
        >
          <span>{dxf.status}</span>
          <Command onClick={() => setDxf(undefined)}>×</Command>
        </div>
      )}
      <div
        data-check-status=''
        className='max-h-24 shrink-0 overflow-y-auto border-t border-borderColor p-2'
        role='status'
      >
        {repair && impact ? (
          <span data-repair-status=''>
            {name(id)} · {impact.filter((v) => v.level === 'blocked').length} blocked on this size
            {source &&
              (blocked
                ? ' · Next DXF check · ' + blocked.detail
                : delivery
                  ? ' · DXF checked'
                  : ' · Checking DXF…')}
          </span>
        ) : (
          <>
            <span className={focused || row.level === 'blocked' ? 'text-error' : 'text-labelColor'}>
              {focused || row.level === 'blocked'
                ? 'Blocked'
                : trial || preview
                  ? 'Preview'
                  : row.level === 'ok'
                    ? row.noTarget
                      ? 'Measured'
                      : 'Checked'
                    : 'Review'}{' '}
              · {!row.seam && row.peer && name(id) + ' ↔ ' + name(row.peer) + ' · '}
            </span>
            {focused && !target
              ? focused.code === 'G16-glyphs'
                ? name(id) + ' · Check the short lines highlighted inside the piece before export.'
                : focused.detail
              : trial && change
                ? name(trial.peer) + ' adjusted · ' + seamHeadline(namedSeam(change, name))
                : target?.kind === 'notch'
                  ? 'Choose where to place the mark on ' + name(id) + '.'
                  : target?.kind === 'pair'
                    ? 'Choose how to complete the outlines of ' + name(id) + '.'
                    : row.why}
          </>
        )}
        {route && route.length > 2 && <div data-link-route=''>{route.map(name).join(' → ')}</div>}
        {error && (
          <div role='alert' className='text-error'>
            {error}
          </div>
        )}
      </div>
      <footer className='flex shrink-0 items-center gap-1 border-t border-borderColor px-1'>
        <Command label='Fit drawing' onClick={() => reset(fit + 1)}>
          ⛶
        </Command>
        {related && !repair && (
          <div data-link-actions='' className='flex min-w-0 items-center gap-1 overflow-x-auto'>
            {row.seam &&
              row.peer &&
              row.level === 'check' &&
              change &&
              !locked &&
              (trial || change.check.priority >= 3) && (
                <Command
                  label='Preview fix on related piece'
                  pressed={!!trial}
                  onClick={() => {
                    warn('');
                    if (trial) {
                      setTrial(undefined);
                      return;
                    }
                    try {
                      setTrial(matchPeer(state, id, row.seam!, skipped, tolerance));
                    } catch (e) {
                      warn(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  {trial ? 'Cancel preview' : row.noTarget ? 'Preview match' : 'Preview fix'}
                </Command>
              )}
            {!trial && row.level === 'check' && (
              <Command
                label='Leave unchanged for this review'
                pressed={accepted.has(row)}
                onClick={() => {
                  const next = new Set(accepted);
                  if (next.has(row)) next.delete(row);
                  else {
                    next.add(row);
                    const target = pending.find((v) => v !== row);
                    if (target) page(linked.indexOf(target));
                  }
                  setAccepted(next);
                }}
              >
                {accepted.has(row) ? 'Review again' : 'Leave as is'}
              </Command>
            )}
            {!trial && change?.row && !preview && row.seam && (
              <Command
                label='Lock ease between notches'
                pressed={!!locked}
                onClick={() => {
                  try {
                    const spec = { kind: 'ease' as const, seam: row.seam! };
                    const next = locked
                      ? rules.filter((r) => r !== locked)
                      : [
                          ...rules,
                          {
                            id: uuid(),
                            pieceId: id,
                            label: 'Seam ease',
                            spec,
                            values: ruleValues(f, id, spec),
                          },
                        ];
                    keep(stageDesk(state, [{ pieceId: id, rules: next }]), id, row.seam, route);
                  } catch (e) {
                    warn(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                {locked ? 'Release ease' : 'Lock ease'}
              </Command>
            )}
          </div>
        )}

        {row.seam &&
          row.peer &&
          row.peer !== row.id &&
          !skipped.has(row.seam) &&
          balance &&
          !trial && <Command onClick={() => balance(row.seam!)}>Balance</Command>}
        {editHere && <Command onClick={() => editAt!(id, editHere)}>edit here</Command>}
        {onDrawing && focused?.code === 'G16-glyphs' && (
          <Command onClick={() => onDrawing(id)}>edit lines</Command>
        )}
        <div className='ml-auto shrink-0'>
          <Command
            main
            label='Edit finding'
            onClick={() => keep(repair?.next ?? trial?.next ?? state, id, row.seam, route)}
          >
            {trial || repair
              ? 'Keep fix'
              : preview
                ? 'Keep & edit'
                : route?.length
                  ? 'Edit together'
                  : row.seam
                    ? 'Edit pair'
                    : 'Edit piece'}
          </Command>
        </div>
      </footer>
    </section>
  );
}

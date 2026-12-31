import { useMemo, useState } from 'react';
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
}: Omit<FitProps, 'initial'> & {
  source?: ShirtDxfSource;
  grades?: (size?: string, issue?: import('./production-issue').ProductionIssue) => void;
  onDrawing?: (id: string) => void;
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
  function page(i: number) {
    locate(false);
    setCursor(i);
    setTrial(undefined);
    warn('');
  }
  const [dxf, setDxf] = useState<{ status: string; ok: boolean }>();
  const [showProduction, setShowProduction] = useState(false);
  const production = useProductionCheck(f, source, !trial);
  const delivery = production.result;
  const blocked = delivery?.status === 'blocked' ? delivery.issue : undefined;
  const finding =
    blocked && (!blocked.size || blocked.size === f.projection.sizeToken)
      ? checks.findIndex(
          (c) =>
            c.id === blocked.pieceId && (blocked.code !== 'notch' || c.title === 'Imported notch'),
        )
      : -1;
  const row = report[cursor] ?? report[0]!;
  const checked = checks.filter((v) => v.seam && !v.noTarget && v.level === 'ok').length;
  const untargeted = checks.filter((v) => v.seam && v.noTarget && !skipped.has(v.seam)).length;
  const route = related ? row.route : undefined;
  const rules = state.plan.rules ?? [];
  const locked = rules.find((r) => r.spec.kind === 'ease' && r.spec.seam === row.seam);
  const [accepted, setAccepted] = useState<ReadonlySet<LinkedFinding>>(new Set());
  const pending = linked.filter((v) => v.level !== 'ok' && !accepted.has(v));
  const count = (level: string) => report.filter((r) => r.level === level).length;
  const id = f.pieces.some((p) => p.pieceId === row.id) ? row.id : f.pieces[0]!.pieceId;
  const focused = located && row === checks[finding] ? blocked : undefined;
  const productionPath =
    finding >= 0 && blocked?.pieceId === id && (showProduction || !!focused)
      ? contourFindingPaths(blocked)
      : undefined;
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
          {f.projection.sizeToken} · {count('blocked') > 0 && count('blocked') + ' blocked · '}
          {related ? pending.length : count('check')} to review
        </span>
        {linked.length > 0 && (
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
      </header>
      <div className='shrink-0 border-b border-borderColor px-2 py-1'>
        {f.seams.length
          ? checked + '/' + f.seams.length + ' seams within tolerance'
          : 'Assembly not checked · no seams'}
        {untargeted > 0 && ' · ' + untargeted + ' without ease target'}
      </div>
      <div data-check-select='' className='flex shrink-0 items-center border-b border-borderColor'>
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
      </div>
      <div className='flex min-h-0 flex-1'>
        {canvas({
          id,
          companions: route ?? (row.peer ? [row.peer] : []),
          seamId: row.seam,
          change,
          canEdit: !preview && !trial,
          source: state.source,
          fixture: trial?.next.plan.candidate ?? f,
          active: true,
          fit,
          activate: () => {},
          interrupt: () => {},
          handles: (unit) => (
            <g
              fill='none'
              pointerEvents='none'
              stroke={
                productionPath || row.level === 'blocked'
                  ? 'var(--color-error)'
                  : 'var(--color-highlightColor)'
              }
              strokeWidth={2 * unit}
            >
              {!trial &&
                (productionPath ?? row.paths)?.map((p, i) =>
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
      {showProduction && !trial && (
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
        className='max-h-24 shrink-0 overflow-y-auto border-t border-borderColor p-2'
        role='status'
      >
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
        {focused
          ? focused.code === 'G16-glyphs'
            ? name(id) + ' · Check the short lines highlighted inside the piece before export.'
            : focused.detail
          : trial && change
            ? name(trial.peer) + ' adjusted · ' + seamHeadline(namedSeam(change, name))
            : row.why}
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
        {related && (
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
        {onDrawing && focused?.code === 'G16-glyphs' && (
          <Command onClick={() => onDrawing(id)}>edit lines</Command>
        )}
        <div className='ml-auto shrink-0'>
          <Command
            main
            label='Edit finding'
            onClick={() => keep(trial?.next ?? state, id, row.seam, route)}
          >
            {trial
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

import { useMemo, useState } from 'react';
import { makeShirtCardPatternDxf, shirtPatternWriteJob } from './export-pattern';
import { Select } from 'ui';
import type { ShirtDxfSource } from './export-project';
import { Command } from './contour-controls';
import { coords } from './contour-review';
import type { FitProps } from './desk-fit-view';
import { seeSeam } from './desk-fit';
import { inspectPattern, checkDxf } from './studio-check';
export function CheckBoard({
  state,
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
}: Omit<FitProps, 'initial'> & {
  source?: ShirtDxfSource;
  grades?: () => void;
  balance?: (id: string) => void;
  preview?: boolean;
}) {
  const f = state.plan.candidate;
  const report = useMemo(
    () => inspectPattern(state.plan, skipped, tolerance),
    [state.plan, skipped, tolerance],
  );
  const [cursor, page] = useState(() =>
      selected
        ? Math.max(
            0,
            report.findIndex((r) => r.seam === selected),
          )
        : 0,
    ),
    [fit, reset] = useState(0);
  const [dxf, setDxf] = useState<{ status: string; ok: boolean }>();
  const [delivery, setDelivery] = useState<{
    fixture: typeof f;
    status: string;
    ok: boolean;
    busy?: boolean;
  }>();
  const row = report[cursor] ?? report[0]!;
  const checked = report.filter((v) => v.seam && v.level === 'ok').length;
  const count = (level: string) => report.filter((r) => r.level === level).length;
  const id = f.pieces.some((p) => p.pieceId === row.id) ? row.id : f.pieces[0]!.pieceId;
  const change = useMemo(() => {
    if (!row.seam || skipped.has(row.seam)) return;
    try {
      return seeSeam(state, id, row.seam, skipped, tolerance).change;
    } catch {
      return undefined;
    }
  }, [row, id, state, skipped, tolerance]);
  return (
    <section data-fit-board='Check' className='flex min-h-0 flex-1 flex-col bg-bgColor text-small'>
      <header className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-1'>
        <Command onClick={close}>{preview ? '← Preview' : '← Edit'}</Command>
        <span className='shrink-0'>
          {f.projection.sizeToken} · {count('blocked')} blocked · {count('check')} to review
        </span>
        <span className='shrink-0'>
          {f.seams.length
            ? checked + '/' + f.seams.length + ' assigned seams within tolerance'
            : 'Assembly not checked · no seams'}
        </span>
        <div className='ml-auto' />
        {grades && <Command onClick={grades}>Sizes</Command>}
        <Command
          disabled={!source}
          label='Check DXF readback'
          onClick={() => {
            if (!source) return;
            try {
              const n = checkDxf(f, source);
              setDxf({
                ok: true,
                status: 'DXF · ' + n + ' cut outlines match by shape, area and perimeter',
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
          disabled={!source || !!delivery?.busy}
          onClick={async () => {
            if (!source) return;
            setDelivery({ fixture: f, status: 'Checking size range…', ok: true, busy: true });
            try {
              const output = await makeShirtCardPatternDxf(f, source, {
                techCardId: 920050,
                fileName: 'check.dxf',
                scope: shirtPatternWriteJob(f, source).scope,
                explainIncomplete: true,
              });
              if (!output) throw Error('Check size coverage before export.');
              setDelivery({
                fixture: f,
                status:
                  'Production DXF · size range passed file checks. Review assembly separately.',
                ok: true,
              });
            } catch (e) {
              setDelivery({
                fixture: f,
                status:
                  'Production DXF · ' +
                  f.projection.sizeToken +
                  ' · ' +
                  (e instanceof Error ? e.message : 'Check size coverage'),
                ok: false,
              });
            }
          }}
        >
          Production DXF
        </Command>
      </header>
      <div className='flex shrink-0 items-center border-b border-borderColor'>
        <Command
          label='Previous finding'
          onClick={() => page((cursor + report.length - 1) % report.length)}
        >
          ←
        </Command>
        <Select
          native
          className='min-w-0 flex-1 text-small'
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
          companions: row.peer ? [row.peer] : [],
          seamId: row.seam,
          change,
          canEdit: !preview,
          source: state.source,
          fixture: f,
          active: true,
          fit,
          activate: () => {},
          interrupt: () => {},
          handles: (unit) => (
            <g
              fill='none'
              pointerEvents='none'
              stroke='var(--color-highlightColor)'
              strokeWidth={2 * unit}
            >
              {row.paths?.map((p, i) =>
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
      {delivery?.fixture === f && (
        <div
          role={delivery.ok ? 'status' : 'alert'}
          data-check-production=''
          className='flex max-h-24 shrink-0 justify-between overflow-y-auto border-t border-borderColor px-2'
        >
          <span>{delivery.status}</span>
          {!delivery.busy && <Command onClick={() => setDelivery(undefined)}>×</Command>}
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
        <span className={row.level === 'blocked' ? 'text-error' : 'text-labelColor'}>
          {preview && 'Preview · '}
          {row.level === 'ok' ? 'Checked' : row.level === 'check' ? 'Review' : 'Blocked'} ·{' '}
          {name(id)}
          {row.peer && ' ↔ ' + name(row.peer)} ·{' '}
        </span>
        {row.why}
      </div>
      <footer className='flex shrink-0 items-center gap-1 border-t border-borderColor px-1'>
        <Command onClick={close}>Back</Command>
        {row.seam && row.peer && row.peer !== row.id && !skipped.has(row.seam) && balance && (
          <Command onClick={() => balance(row.seam!)}>Balance</Command>
        )}
        <Command label='Fit drawing' onClick={() => reset(fit + 1)}>
          ⛶
        </Command>
        <div className='ml-auto'>
          <Command main label='Edit finding' onClick={() => keep(state, id, row.seam)}>
            {preview ? 'Keep & edit' : row.seam ? 'Edit pair' : 'Edit piece'}
          </Command>
        </div>
      </footer>
    </section>
  );
}

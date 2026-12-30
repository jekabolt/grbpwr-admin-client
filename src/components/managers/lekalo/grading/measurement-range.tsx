import { useLayoutEffect, useRef, useState } from 'react';
import { Button, EmptyCell, Select } from 'ui';
import { signed } from './panels';
import { fittingChoices, type CompareGrading } from './comparison';
import type { GradeScene } from './view';
import { gradeRun } from './height-grid';
import type { MeasureChoice, MeasureCheck } from './measurement';

const format = (n?: number) => (n === undefined ? <EmptyCell /> : String(Number(n.toFixed(2))));
const cells =
  'grid w-full grid-cols-[minmax(0,1fr)_repeat(2,minmax(0,1fr))_minmax(0,1.4fr)] items-center gap-1 text-right';

export function MeasurementRange({
  scene,
  active,
  choice,
  checks,
  onSize,
  onCompare,
  sourceSizes,
}: {
  scene: GradeScene;
  active: string;
  choice?: MeasureChoice;
  checks?: MeasureCheck[];
  onSize: (key: string) => void;
  onCompare?: CompareGrading;
  sourceSizes: readonly string[];
}) {
  const [partner, setPartner] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setLoading(false);
    setError('');
    return () => request.current?.abort();
  }, [scene, active, choice?.key]);
  const options = fittingChoices(scene, active, sourceSizes);
  const from = options.find((o) => o.key === active);
  const partners = options.filter((o) => o.source !== from?.source);
  const to =
    partners.find((o) => o.key === partner) ??
    partners.find((o) => o.key === scene.sheet.base) ??
    partners[0];
  const pom = choice?.pom;
  const reference = checks?.[gradeRun(scene.series, active).zero];
  const specifications = checks?.some((r) => r.target !== undefined);
  const delta = (n?: number) => (n === undefined ? <EmptyCell /> : signed(n));
  const tolerance = pom && (pom.lowerMm !== undefined || pom.upperMm !== undefined);
  const compare = async () => {
    if (!onCompare || !from || !to || loading) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      await onCompare(
        from.source,
        to.source,
        {
          piece: scene.sheet.pieceId,
          pom: pom?.id,
          cut: choice?.side
            ? {
                label: choice.label,
                sizes: new Map(
                  options.map(
                    (o) => [o.source, checks?.find((r) => r.key === o.key)?.cut] as const,
                  ),
                ),
              }
            : undefined,
        },
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Review both sizes.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  return (
    <section
      aria-label='Measurements and fit'
      data-measure-range=''
      className='col-span-full grid min-w-0 gap-2 tabular-nums'
    >
      {!choice && (
        <span>
          Select two matched points on the cut or add a garment measurement in the pattern.
        </span>
      )}
      {checks && (
        <div className='grid min-w-0 content-start gap-1' data-measure-rows=''>
          <div className='flex flex-wrap justify-between gap-1 text-labelColor'>
            <span>2D · {pom ? 'GARMENT' : 'ALONG CUT'} · mm</span>
            {tolerance && (
              <span>
                −{pom.lowerMm ?? 0} / +{pom.upperMm ?? 0}
              </span>
            )}
          </div>
          <div className={cells + ' px-1 text-labelColor'}>
            <span className='text-left'>SIZE</span>
            <span>ACTUAL</span>
            <span>{specifications ? 'SPEC' : 'STEP'}</span>
            <span className='break-words'>
              {specifications ? 'TO SPEC' : 'FROM ' + (reference?.label ?? 'BASE')}
            </span>
          </div>
          <div
            className='max-h-[36dvh] overflow-auto overscroll-contain'
            role='group'
            aria-label='Check by size'
          >
            {checks.map(
              ({ key, label, actual, target, gap, issue, selectable, step, fromReference }, i) => (
                <Button
                  key={key || 'gap:' + i}
                  type='button'
                  variant='surface'
                  size='xs'
                  className={
                    '!h-auto w-full !whitespace-normal break-all border-t border-hairline !px-1 !py-1 ' +
                    (key === active ? '!bg-pageBg !text-highlightColor' : '')
                  }
                  aria-pressed={key === active}
                  disabled={!selectable || loading}
                  onClick={() => onSize(key)}
                >
                  <span className={cells}>
                    <span className='text-left'>{label}</span>
                    <span>{format(actual)}</span>
                    <span>{specifications ? format(target) : delta(step)}</span>
                    <span>
                      {issue ?? delta(specifications ? gap?.change : fromReference)}
                      {gap?.within !== undefined && (
                        <span className='block text-micro'>
                          {gap.within ? 'WITHIN' : 'OUTSIDE'}
                        </span>
                      )}
                    </span>
                  </span>
                </Button>
              ),
            )}
          </div>
        </div>
      )}
      <div className='flex flex-wrap content-start items-center gap-1 border-t border-hairline pt-2'>
        {!onCompare || !from || !to ? (
          <span className='text-labelColor'>
            3D ·{' '}
            {!onCompare
              ? 'Requires a verified DXF + RUL assembly for two sizes.'
              : !from
                ? 'No assembly for this size or height.'
                : 'No second assembly in this row.'}
          </span>
        ) : (
          <>
            <span>3D · {from.label} /</span>
            <Select
              native
              className='min-w-0 max-w-24'
              aria-label='Compare fitting with'
              value={to.key}
              disabled={loading}
              onChange={(e) => setPartner(e.target.value)}
            >
              {partners.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </Select>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className='ml-auto'
              disabled={loading}
              onClick={compare}
            >
              {loading ? 'LOADING…' : 'COMPARE FIT'}
            </Button>
            <span className='w-full text-labelColor'>
              Applied cuts only · {from.source} / {to.source}
            </span>
          </>
        )}
      </div>
      {error && (
        <span className='col-span-full' role='alert'>
          {error}
        </span>
      )}
    </section>
  );
}

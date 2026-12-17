import { useState } from 'react';
import { Button, CheckboxCommon, Text } from 'ui';
import { downloadFile } from 'lib/pattern-export/download';
import {
  flatLayoutUnavailable, flatDrawingStyle, flatFinishCenter, flatFinishRadius, flatPathData, flatPaths, flatCaption,
  flatStitchLegend, shirtFlatsSvg, type ShirtFlats,
} from './tech-flats';
import { flatStitchKey, flatStitchNotation } from './flat-stitch-notation';

export function ShirtTechFlatsSheet({
  flats, size, stitches, onStitches, hasSewing,
}: {
  flats?: ShirtFlats;
  size: string;
  stitches: boolean;
  onStitches: (visible: boolean) => void;
  hasSewing: boolean;
}) {
  const [viewMode, setViewMode] = useState<'both' | 'front' | 'back' | 'collar'>('both');
  const [pickedStitch, setPickedStitch] = useState<string>();
  const stitchTypes = flats ? flatStitchLegend(flats) : [];
  const activeStitch = stitchTypes.some((stitch) => flatStitchKey(stitch) === pickedStitch) ? pickedStitch : undefined;
  const neck = flats?.front.find(({ kind }) => kind === 'interior');
  const collarBox = neck && (() => {
    const left = Math.min(...neck.points.map(({ x }) => x));
    const right = Math.max(...neck.points.map(({ x }) => x));
    const top = Math.min(...neck.points.map(({ y }) => y));
    const openingBottom = Math.max(...neck.points.map(({ y }) => y));
    const pad = (right - left) * 0.42;
    const firstButton = flats?.front.find(({ kind, points }) =>
      kind === 'hardware' && points.every(({ x, y }) => x > left && x < right && y < openingBottom + 2 * pad));
    const bottom = Math.max(openingBottom + pad * 1.65,
      firstButton ? Math.max(...firstButton.points.map(({ y }) => y)) + pad * 0.26 : openingBottom);
    const cropTop = Math.max(0, top - pad * 0.3);
    return [left - pad, cropTop, right - left + 2 * pad, bottom - cropTop].join(' ');
  })();
  const views = [
    { id: 'both', label: 'Front and back' }, { id: 'front', label: 'Front detail' },
    { id: 'back', label: 'Back detail' }, ...(collarBox ? [{ id: 'collar', label: 'Collar detail' } as const] : []),
  ] as const;
  const collarOnly = viewMode === 'collar' && Boolean(collarBox);
  const hasStitches = stitchTypes.length > 0 || Boolean(flats?.finishNotes.length);
  return (
    <section aria-label='Garment flats' className='@container/flat space-y-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Text component='p' role='status' size='micro' className='text-labelColor'>
          {flats ? flatCaption(flats) : hasSewing ? flatLayoutUnavailable : 'Add pattern pieces and sewing to generate flats.'}
        </Text>
        <div className='flex flex-wrap items-center gap-2'>
          {flats && (
            <Button type='button' size='xs' variant='secondary' onClick={() => downloadFile(
              new Blob([shirtFlatsSvg(flats, stitches)], { type: 'image/svg+xml;charset=utf-8' }),
              `lekalo-${size}-flats.svg`,
            )}>Export SVG</Button>
          )}
        </div>
      </div>
      {flats && (
        <>
          <div role='group' aria-label='Flat view' className='flex flex-wrap gap-1'>
            {views.map(({ id, label }) => (
              <Button key={id} type='button' size='xs' variant={viewMode === id ? 'main' : 'secondary'}
                aria-pressed={viewMode === id} onClick={() => setViewMode(id)}>
                {label}
              </Button>
            ))}
          </div>
          <div className={'grid gap-4 border-y border-hairline py-4 ' +
            (viewMode === 'both' ? '@min-[37rem]/flat:grid-cols-2' : '')}>
            {(['front', 'back'] as const).filter((view) => viewMode === 'both' || viewMode === view || (view === 'front' && viewMode === 'collar')).map((view) => {
              const title = collarOnly ? 'Collar and placket' : view === 'front' ? 'Front' : 'Back';
              const selectedPaths = activeStitch ? flats[view].filter(({ stitch }) => stitch &&
                flatStitchKey(stitch) === activeStitch) : [];
              const focusPath = selectedPaths[Math.floor(selectedPaths.length / 2)];
              const focusPoint = focusPath?.points[Math.floor(focusPath.points.length / 2)];
              return (
                <figure key={view} className='flex min-w-0 flex-col items-center gap-2'>
                  <svg role='img' aria-label={`${title} technical flat`} viewBox={collarOnly ? collarBox : `0 0 ${flats.width} ${flats.height}`}
                    className='h-auto w-full max-w-[44rem]'
                    fill='none' strokeLinecap='round' strokeLinejoin='round'>
                    {flatPaths(flats[view], stitches).map((path, index) => {
                      const ink = flatDrawingStyle(path, flats.source);
                      const key = path.stitch && flatStitchKey(path.stitch);
                      const selected = activeStitch && key === activeStitch;
                      const color = selected && path.stitch ? flatStitchNotation[path.stitch.kind].color : ink.color;
                      return <path key={index} data-flat-line={path.kind} data-flat-stitch={path.stitch?.label}
                        data-flat-construction={path.construction}
                        d={flatPathData(path.points)} stroke={color} fill={path.kind === 'interior' ? color : undefined}
                        strokeWidth={selected ? Math.max(3, ink.width * 1.55) : ink.width}
                        opacity={activeStitch && key && !selected ? 0.22 : 1}
                        strokeDasharray={ink.dash?.join(' ')} />;
                    })}
                    {stitches && focusPoint && focusPath?.stitch && (
                      <circle cx={focusPoint.x} cy={focusPoint.y} r={12} data-flat-stitch-focus=''
                        stroke={flatStitchNotation[focusPath.stitch.kind].color} strokeWidth={2.2}
                        strokeDasharray='3 3' />
                    )}
                    {stitches && flats.finishMarks[view].map((mark) => {
                      const { x, y } = flatFinishCenter(mark, flats);
                      return <g key={mark.number} data-flat-finish={mark.number}>
                        <path d={flatPathData([mark.at, { x, y }])} stroke='#181818' />
                        <circle cx={x} cy={y} r={flatFinishRadius} fill='white' stroke='#181818' strokeWidth={2} />
                        <text x={x} y={y + 6} fontSize={18} textAnchor='middle' fill='#181818'>{mark.number}</text>
                      </g>;
                    })}
                  </svg>
                  <figcaption className='flex flex-wrap items-baseline justify-center gap-x-2 text-micro'>
                    <span className='font-semibold'>{title}</span>
                    {view === 'back' && flats.back.some(({ construction }) => construction === 'Back pleat') && (
                      <span className='text-labelColor'>Knife pleat · folded return</span>
                    )}
                  </figcaption>
                </figure>
              );
            })}
          </div>
          {!!flats.constructionIssues?.length && (
            <details className='border-b border-hairline pb-2 text-micro'>
              <summary className='cursor-pointer font-semibold'>Construction to review · {flats.constructionIssues.length}</summary>
              <ul className='mt-2 list-disc space-y-1 pl-5'>
                {flats.constructionIssues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            </details>
          )}
          {hasStitches && (
            <label className='flex w-fit items-center gap-2 text-micro'>
              <CheckboxCommon name='flat-stitching' checked={stitches} onChange={(visible) => {
                if (!visible) setPickedStitch(undefined);
                onStitches(visible);
              }} />
              Stitching lines
            </label>
          )}
          {stitches && stitchTypes.length > 0 && (
            <div role='group' aria-label='Stitch types' className='flex flex-wrap gap-1.5'>
              {stitchTypes.map((stitch) => {
                const key = flatStitchKey(stitch);
                const ink = flatStitchNotation[stitch.kind];
                return <Button key={key} type='button' size='xs' variant={activeStitch === key ? 'main' : 'secondary'}
                  className='items-center gap-1.5 whitespace-nowrap normal-case!' aria-pressed={activeStitch === key}
                  onClick={() => setPickedStitch((current) => current === key ? undefined : key)}>
                  <svg viewBox='0 0 40 12' width={33} height={12} aria-hidden fill='none'
                    className='shrink-0' strokeLinecap='round' strokeLinejoin='round'>
                    {ink.sample.map((points, index) => <path key={index} d={flatPathData(points)}
                      stroke={activeStitch === key ? 'currentColor' : ink.color}
                      strokeWidth={ink.width} strokeDasharray={ink.dash?.join(' ')} />)}
                  </svg>
                  {stitch.label}
                </Button>;
              })}
            </div>
          )}
          {stitches && flats.finishNotes.length > 0 && (
            <div className='space-y-1 border-t border-hairline pt-2'>
              <Text component='h3' size='micro' className='font-semibold'>Seam finishes</Text>
              <ol className='list-decimal space-y-0.5 pl-5 text-micro'>
                {flats.finishNotes.map(({ number, seam, finish }) =>
                  <li key={number} value={number}>{seam} · {finish}</li>)}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  );
}

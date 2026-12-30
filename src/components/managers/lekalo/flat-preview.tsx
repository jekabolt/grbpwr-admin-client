import { useMemo, useState } from 'react';
import { Button } from 'ui';
import { bboxOf } from 'lib/pattern-import/write/geom';
import type { FlatDrawingIssue } from './loose-pattern';

export function FlatPreview({ issue }: { issue: FlatDrawingIssue }) {
  const { page } = issue;
  const [filter, setFilter] = useState('All');
  const drawing = useMemo(() => {
    const groups = new Map<string, string[]>();
    if (page.paths.reduce((n, p) => n + p.pts.length, 0) > 300000) return;
    const points = page.paths.flatMap((p) => p.pts);
    if (!points.length) return;
    const box = bboxOf(points);
    const w = box.maxX - box.minX,
      h = box.maxY - box.minY,
      pad = Math.max(w, h, 1) * 0.03;
    for (const p of page.paths) {
      if (!p.pts.length) continue;
      const layer = page.styles[p.style]?.layer?.trim().toUpperCase();
      const key = layer === 'CUT' ? 'Cut' : layer === 'SEAM' ? 'Stitch' : 'Other';
      const list = groups.get(key) ?? [];
      list.push('M' + p.pts.map(({ x, y }) => x + ',' + y).join(' ') + (p.closed ? 'Z' : ''));
      groups.set(key, list);
    }
    return {
      viewBox: [box.minX - pad, -box.maxY - pad, w + 2 * pad, h + 2 * pad].join(' '),
      layers: Array.from(groups, ([key, paths]) => ({ key, d: paths.join(' ') })),
    };
  }, [page]);
  return (
    <div data-flat-preview='' className='grid min-w-0 gap-2 text-small'>
      <p className='break-words'>{issue.message}</p>
      {drawing ? (
        <>
          <div role='group' aria-label='Show DXF layer' className='flex flex-wrap gap-1'>
            {['All', ...drawing.layers.map((l) => l.key)].map((label) => (
              <Button
                type='button'
                key={label}
                size='xs'
                variant={filter === label ? 'main' : 'secondary'}
                className='min-h-11 min-w-11'
                aria-pressed={filter === label}
                onClick={() => setFilter(label)}
              >
                {label}
              </Button>
            ))}
          </div>
          <svg
            role='img'
            aria-label='Original flat outlines'
            className='h-[38dvh] w-full border border-hairline'
            viewBox={drawing.viewBox}
          >
            <g transform='scale(1 -1)' fill='none'>
              {drawing.layers
                .filter((l) => filter === 'All' || filter === l.key)
                .map(({ key, d }) => (
                  <path
                    key={key}
                    d={d}
                    stroke={key === 'Stitch' ? 'var(--color-highlightColor)' : 'currentColor'}
                    opacity={key === 'Other' && filter === 'All' ? 0.45 : 1}
                    vectorEffect='non-scaling-stroke'
                  />
                ))}
            </g>
          </svg>
        </>
      ) : (
        <span>Drawing too large to preview.</span>
      )}
      <span>Your pattern has not changed.</span>
    </div>
  );
}

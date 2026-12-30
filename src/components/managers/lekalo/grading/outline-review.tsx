import { useState } from 'react';
import { Button, Select, ViewSwitch, ChevronDownIcon } from 'ui';
import { bboxOf } from 'lib/grade-map/geom';
import type { OutlineCheck } from './outline-report';
import { line } from './artwork';
import { PiecePreview, preparePreview } from './piece-preview';

type Selection = {
  piece: string;
  size: string;
  path: 'cut' | 'sewing';
  direction: 'fromFile' | 'fromProject';
  zoom: boolean;
};
const worst = (row: OutlineCheck) =>
  Math.max(row.cut.distance?.max ?? 0, row.sewing?.distance?.max ?? 0);
const amount = (n: number) => (n > 0.000001 && n < 0.00005 ? '<0.0001 mm' : n.toFixed(4) + ' mm');

export function OutlineSummary({ rows, open }: { rows: OutlineCheck[]; open: () => void }) {
  const errors = rows.filter((row) => row.issues.length);
  return (
    <Button
      variant='secondary'
      size='sm'
      className='flex items-center justify-between w-full'
      onClick={open}
    >
      <span>Inspect outlines</span>
      <span className='flex items-center gap-2'>
        {errors.length
          ? errors.length + ' to check'
          : 'Max ' + amount(rows.reduce((n, r) => Math.max(n, worst(r)), 0))}
        <ChevronDownIcon className='size-3 -rotate-90' aria-hidden />
      </span>
    </Button>
  );
}
function choice(row: OutlineCheck): Selection {
  const path =
    row.issues.some((i) => i.includes('sewing')) ||
    (row.sewing?.distance?.max ?? 0) > (row.cut.distance?.max ?? 0)
      ? 'sewing'
      : 'cut';
  const d = row[path]?.distance;
  return {
    piece: row.piece,
    size: row.size,
    path,
    direction: d && d.fromProject.mm > d.fromFile.mm ? 'fromProject' : 'fromFile',
    zoom: false,
  };
}

export function OutlineReview({
  rows,
  pieceLabel,
  back,
  saved,
  remember,
  openGrade,
  format,
}: {
  rows: OutlineCheck[];
  pieceLabel: (id: string) => string | undefined;
  back: () => void;
  saved?: Selection;
  remember: (value: Selection) => void;
  openGrade?: (piece: string, size: string) => void;
  format: string;
}) {
  const sorted = [...rows].sort(
    (a, b) => Number(!!b.issues.length) - Number(!!a.issues.length) || worst(b) - worst(a),
  );
  const [only, setOnly] = useState(false);
  const failed = sorted.filter((r) => r.issues.length);
  const visible = only && failed.length ? failed : sorted;
  const row = visible.find((r) => r.piece === saved?.piece && r.size === saved?.size) ?? visible[0];
  const current = saved?.piece === row.piece && saved?.size === row.size ? saved : choice(row);
  const path = current.path === 'sewing' && row.sewing ? 'sewing' : 'cut';
  const active = row[path]!;
  const d = active.distance;
  const peak = d?.[current.direction];
  const cut = row.cut.file ?? row.cut.project;
  const box = bboxOf([
    ...cut,
    ...row.cut.project,
    ...(row.sewing?.file ?? []),
    ...(row.sewing?.project ?? []),
  ]);
  const zoom = current.zoom && peak;
  const span = zoom
    ? peak.mm > 1e-6
      ? Math.max(0.15, peak.mm * 8)
      : 3
    : Math.max(1, box.maxX - box.minX, box.maxY - box.minY) * 1.13;
  const x = zoom ? (peak.at.x + peak.nearest.x) / 2 : (box.maxX + box.minX) / 2;
  const y = zoom ? (peak.at.y + peak.nearest.y) / 2 : (box.maxY + box.minY) / 2;
  const sizes = rows.filter((r) => r.piece === row.piece && visible.includes(r));
  const pieces = [...new Set(visible.map((r) => r.piece))];
  const set = (s: Partial<Selection>) => remember({ ...current, ...s });
  const dir = (p: 'cut' | 'sewing') => {
    const distance = row[p]?.distance;
    set({
      path: p,
      direction:
        distance && distance.fromProject.mm > distance.fromFile.mm ? 'fromProject' : 'fromFile',
    });
  };
  return (
    <section
      aria-label='Outline inspection'
      className='flex flex-col gap-2 px-2 py-1 text-micro tabular-nums [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11'
    >
      <div className='flex items-center gap-2'>
        <Button size='sm' variant='secondary' onClick={back} autoFocus>
          ‹ Back to export
        </Button>
        <strong>
          {format} · {rows.length} cuts
        </strong>
        {!!failed.length && (
          <Button
            className='ml-auto'
            size='sm'
            variant={only ? 'main' : 'secondary'}
            aria-pressed={only}
            onClick={() => setOnly(!only)}
          >
            {failed.length} to check
          </Button>
        )}
      </div>
      <div className='flex flex-wrap gap-2 items-center border-t border-borderColor pt-2'>
        <Select
          native
          className='w-auto max-w-52'
          aria-label='Checked piece'
          value={row.piece}
          onChange={(e) => remember(choice(visible.find((r) => r.piece === e.target.value)!))}
        >
          {pieces.map((id) => {
            const r = visible.find((o) => o.piece === id)!;
            const name = pieceLabel(id) ?? r.name;
            return (
              <option value={id} key={id}>
                {name}
                {name === id ? '' : ' · ' + id}
                {failed.some((f) => f.piece === id) ? ' · Check' : ''}
              </option>
            );
          })}
        </Select>
        <Select
          native
          className='w-auto'
          aria-label='Checked size'
          value={row.size}
          onChange={(e) => remember(choice(sizes.find((r) => r.size === e.target.value)!))}
        >
          {sizes.map((r) => (
            <option key={r.size} value={r.size}>
              {r.size}
              {r.issues.length ? ' · Check' : ''}
            </option>
          ))}
        </Select>
        {row.sewing && (
          <ViewSwitch
            label='Checked line'
            options={[
              { value: 'cut', label: 'Cut' },
              { value: 'sewing', label: 'Sewing' },
            ]}
            value={path}
            onChange={dir}
          />
        )}
        {peak && (
          <Button
            size='sm'
            className='ml-auto'
            variant={zoom ? 'main' : 'secondary'}
            aria-pressed={!!zoom}
            onClick={() => set({ zoom: !zoom })}
          >
            {zoom ? 'Whole piece' : 'Lens'}
          </Button>
        )}
      </div>
      <svg
        role='img'
        aria-label={row.piece + ' · ' + row.size + ' · ' + path}
        className='w-full h-[clamp(9rem,37dvh,26rem)]'
        viewBox={[x - span / 2, -y - span / 2, span, span].join(' ')}
      >
        <PiecePreview drawing={preparePreview(row.piece, cut, row.artwork)} />
        {active.file && (
          <polygon
            points={line(active.file)}
            fill='none'
            vectorEffect='non-scaling-stroke'
            strokeWidth={2}
            className='stroke-highlightColor'
          />
        )}
        {active.project && (
          <polygon
            points={line(active.project)}
            fill='none'
            vectorEffect='non-scaling-stroke'
            strokeWidth={1.4}
            strokeDasharray='4 4'
            stroke='currentColor'
          />
        )}
        {peak && peak.mm > 1e-6 && (
          <g
            data-max-distance=''
            className={d?.within ? 'stroke-highlightColor' : 'stroke-error'}
            strokeWidth={2}
            fill='none'
          >
            <line
              x1={peak.at.x}
              y1={-peak.at.y}
              x2={peak.nearest.x}
              y2={-peak.nearest.y}
              vectorEffect='non-scaling-stroke'
            />
            {zoom && (
              <circle
                cx={peak.nearest.x}
                cy={-peak.nearest.y}
                r={span * 0.008}
                className='fill-bgColor'
                vectorEffect='non-scaling-stroke'
              />
            )}
            <circle
              cx={peak.at.x}
              cy={-peak.at.y}
              r={span * 0.017}
              vectorEffect='non-scaling-stroke'
            />
          </g>
        )}
      </svg>
      <div className='flex gap-4 items-center justify-center'>
        {active.project && (
          <span className='flex items-center gap-1'>
            <span aria-hidden className='w-6 border-t border-dashed border-current' />
            Project
          </span>
        )}
        {active.file && (
          <span className='flex items-center gap-1 text-highlightColor'>
            <span aria-hidden className='w-6 border-t-2 border-current' />
            Reopened file
          </span>
        )}
        {d && <span>Limit {d.limit} mm</span>}
      </div>
      {d && peak ? (
        <div role='group' aria-label='Largest distance' className='grid grid-cols-2 gap-1'>
          {(['fromFile', 'fromProject'] as const).map((key) => (
            <Button
              size='sm'
              key={key}
              variant={key === current.direction ? 'main' : 'secondary'}
              aria-pressed={key === current.direction}
              onClick={() => set({ direction: key })}
            >
              {key === 'fromFile' ? 'File → Project' : 'Project → File'} · {amount(d[key].mm)}
            </Button>
          ))}
        </div>
      ) : (
        <p className='text-center'>
          {path === 'sewing' && !active.file && !active.project
            ? 'No sewing line in this size'
            : 'No matching line to compare'}
        </p>
      )}
      {row.issues.length > 0 && (
        <p role='alert' className='text-error'>
          {row.issues.join(' · ')}
        </p>
      )}
      <div className='flex items-center gap-2 justify-between border-t border-borderColor pt-2'>
        <span className='text-labelColor'>
          {!row.sewing
            ? 'Cuts only · sewing and marks not checked'
            : row.artwork?.features
              ? row.artwork.features.notches.length +
                ' notches · ' +
                row.artwork.features.drills.length +
                ' drills · ' +
                row.artwork.features.internal.length +
                ' internal lines'
              : 'No construction marks read'}
        </span>
        {openGrade && (
          <Button size='sm' variant='secondary' onClick={() => openGrade(row.piece, row.size)}>
            Open grading
          </Button>
        )}
      </div>
    </section>
  );
}
export type OutlineSelection = Selection;

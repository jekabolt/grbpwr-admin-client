import { useState, useRef, useEffect } from 'react';
import { Button, Input, Select } from 'ui';
import { bboxOf, dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { line } from './artwork';
import {
  cornerPairs,
  localReference,
  readContourFiles,
  type DxfBatch,
  type DxfCut,
  type ContourSet,
} from './contour-files';
import type { RevisionSession } from './revision-panel';

function VertexPicker({
  label,
  points,
  value,
  onChange,
}: {
  label: string;
  points: readonly ShirtPoint[];
  value: number;
  onChange: (i: number) => void;
}) {
  const box = bboxOf(points);
  const span = Math.max(1, box.maxX - box.minX, box.maxY - box.minY);
  const p = points[value] ?? points[0];
  return (
    <div className='flex min-w-0 flex-col gap-1'>
      {label}
      <svg
        role='img'
        aria-label={label + ' outline'}
        className='h-24 w-full cursor-crosshair bg-pageBg'
        viewBox={[
          box.minX - span / 10,
          -box.maxY - span / 10,
          box.maxX - box.minX + span / 5,
          box.maxY - box.minY + span / 5,
        ].join(' ')}
        onClick={(e) => {
          const svg = e.currentTarget,
            matrix = svg.getScreenCTM();
          if (!matrix) return;
          const pos = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
          const where = { x: pos.x, y: -pos.y };
          const nearest = points
            .map((q, i) => ({ i, d: dist(q, where) }))
            .sort((a, b) => a.d - b.d);
          if (nearest[0].d < span / 6 && nearest[1].d - nearest[0].d > 1e-6) onChange(nearest[0].i);
        }}
      >
        <polygon
          points={line(points)}
          stroke='currentColor'
          fill='none'
          vectorEffect='non-scaling-stroke'
        />
        <circle cx={p.x} cy={-p.y} r={span / 24} fill='var(--color-highlightColor)' />
      </svg>
      <Select
        native
        className='w-auto max-w-36'
        aria-label={label + ' vertex'}
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {points.map((q, i) => (
          <option key={i} value={i}>
            V{i + 1} · {q.x.toFixed(1)}, {q.y.toFixed(1)}
          </option>
        ))}
      </Select>
    </div>
  );
}

function MatchVertices({
  cut,
  points,
  change,
  back,
}: {
  cut: DxfCut;
  points: readonly ShirtPoint[];
  change: (patch: Partial<DxfCut>) => void;
  back: () => void;
}) {
  const [a, left] = useState(0),
    [b, right] = useState(0);
  const pairs = cut.pairs ?? cornerPairs(points, cut.points);
  return (
    <div className='grade-pair-vertices grid gap-2 px-2 pb-2'>
      <div className='grid grid-cols-2 gap-2'>
        <VertexPicker label='Reference' points={points} value={a} onChange={left} />
        <VertexPicker label='Incoming' points={cut.points} value={b} onChange={right} />
      </div>
      <div className='min-w-0 flex flex-col gap-1'>
        <div className='flex flex-wrap items-center gap-1'>
          <Button type='button' size='xs' variant='secondary' onClick={back}>
            HIDE MATCHES
          </Button>
          <span>
            {cut.block} · {cut.size}
          </span>
        </div>
        <div className='flex flex-wrap gap-1'>
          <Button
            type='button'
            size='xs'
            onClick={() =>
              change({ pairs: [...pairs.filter(([i, j]) => i !== a && j !== b), [a, b]] })
            }
          >
            PAIR V{a + 1} + V{b + 1}
          </Button>
          <Button type='button' size='xs' variant='secondary' onClick={() => change({ pairs: [] })}>
            CLEAR
          </Button>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            onClick={() => change({ pairs: undefined })}
          >
            AUTO
          </Button>
        </div>
        <div>
          {cut.pairs ? 'Manual' : 'Suggested'} · {pairs.length} pairs · select to remove
        </div>
        <div className='flex flex-wrap gap-1'>
          {pairs.map(([i, j], k) => (
            <Button
              type='button'
              size='xs'
              variant='secondary'
              key={i}
              onClick={() => change({ pairs: pairs.filter((_, index) => index !== k) })}
            >
              V{i + 1} ↔ V{j + 1}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ContourIntake({
  project = false,
  session,
  update,
}: {
  project?: boolean;
  session: RevisionSession;
  update: (s: RevisionSession) => void;
}) {
  const { model, contours } = session;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null),
    alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [n, setFile] = useState(0),
    [index, setIndex] = useState(0),
    [manual, setManual] = useState(false);
  async function load(files: File[]) {
    setBusy(true);
    setError('');
    try {
      const data = await readContourFiles(model, files);
      if (!alive.current) return;
      setFile(0);
      setIndex(
        Math.max(
          0,
          data.files[0].cuts.findIndex((c) => c.use && c.size !== model.sheet.base),
        ),
      );
      setManual(false);
      update({ ...session, contours: data });
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const file = contours?.files[n],
    cut = file?.cuts[index];
  function changeSet(set: ContourSet) {
    update({ ...session, contours: set });
  }
  function changeFile(patch: Partial<DxfBatch>) {
    if (!contours || !file) return;
    const updated = { ...file, ...patch };
    const files = contours.files.map((f, i) => (i === n ? updated : f));
    const used = new Set([
      ...model.sheet.sizes,
      ...files.flatMap((f) => f.cuts.filter((c) => c.use && c.size).map((c) => c.size)),
    ]);
    changeSet({
      files,
      order: [...new Set([...contours.order.filter((s) => used.has(s)), ...used])],
    });
  }
  function changeCut(patch: Partial<DxfCut>) {
    if (!file) return;
    changeFile({ cuts: file.cuts.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  }
  if (manual && cut?.use) {
    return (
      <MatchVertices
        cut={cut}
        points={localReference(model, cut.size)}
        change={changeCut}
        back={() => setManual(false)}
      />
    );
  }
  return (
    <div className='min-w-0 px-2 pb-2'>
      <input
        type='file'
        hidden
        ref={input}
        accept='.dxf'
        multiple
        aria-label='Size DXF files'
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) void load(files);
        }}
      />
      {!contours && (
        <p className='pb-2'>
          Select a graded DXF or one DXF per size. Match cuts to {model.sheet.pieceId} · base{' '}
          {model.sheet.base}. Original files and marks stay in the project.
        </p>
      )}
      <div className='flex flex-wrap items-center gap-1'>
        {!project && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? 'READING…' : contours ? 'RESELECT' : 'CHOOSE DXF FILES'}
          </Button>
        )}
        {contours && (
          <span>
            {contours.files.length} files ·{' '}
            {contours.files.reduce((sum, f) => sum + f.cuts.filter((c) => c.use).length, 0)} cuts
          </span>
        )}
      </div>
      {error && (
        <div role='alert' className='text-error'>
          {error}
        </div>
      )}
      {contours && file && cut && (
        <div className='grade-revision-options grid gap-2 pt-2'>
          <div className='flex flex-col gap-1'>
            <div className='flex flex-wrap items-center gap-1'>
              File
              <Select
                native
                className='w-auto max-w-36'
                aria-label='Source DXF'
                value={String(n)}
                onChange={(e) => {
                  const f = Number(e.target.value);
                  setFile(f);
                  setIndex(
                    Math.max(
                      0,
                      contours.files[f].cuts.findIndex((c) => c.use),
                    ),
                  );
                  setManual(false);
                }}
              >
                {contours.files.map((f, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {f.file}
                  </option>
                ))}
              </Select>
            </div>
            <div className='flex flex-wrap items-center gap-1'>
              Units
              <Select
                native
                className='w-auto max-w-36'
                aria-label='Drawing units'
                value={file.scale === undefined ? '' : String(file.scale)}
                onChange={(e) =>
                  changeFile({ scale: e.target.value ? Number(e.target.value) : undefined })
                }
              >
                <option value=''>CONFIRM</option>
                <option value='1'>MM</option>
                <option value='10'>CM</option>
                <option value='25.4'>IN</option>
                {![1, 10, 25.4].includes(file.originalScale) && (
                  <option value={file.originalScale}>{file.originalScale} MM / UNIT</option>
                )}
              </Select>
              <span className='text-labelColor'>{file.units}</span>
            </div>
            <div className='flex flex-wrap items-center gap-1'>
              Position
              <Select
                native
                className='w-auto max-w-36'
                aria-label='DXF position'
                value={file.position}
                onChange={(e) => changeFile({ position: e.target.value as DxfBatch['position'] })}
              >
                <option value=''>CONFIRM</option>
                <option value='base'>ALIGN BASE</option>
                <option value='drawn'>AS DRAWN</option>
                <option value='shift'>OFFSET MM</option>
              </Select>
            </div>
            {file.position === 'shift' && (
              <div className='flex items-center gap-1'>
                X
                <Input
                  className='max-w-24'
                  aria-label='Offset X mm'
                  value={file.x}
                  onChange={(e) => changeFile({ x: e.target.value })}
                />
                Y
                <Input
                  className='max-w-24'
                  aria-label='Offset Y mm'
                  value={file.y}
                  onChange={(e) => changeFile({ y: e.target.value })}
                />
              </div>
            )}
          </div>
          <div className='flex min-w-0 flex-col gap-1'>
            <div className='flex flex-wrap gap-1 items-center'>
              Cut
              <Select
                native
                className='w-auto max-w-36'
                aria-label='Drawing cut'
                value={String(index)}
                onChange={(e) => {
                  setIndex(Number(e.target.value));
                  setManual(false);
                }}
              >
                {file.cuts.map((c, i) => (
                  <option key={i} value={i}>
                    {c.use ? '✓ ' : '– '}
                    {c.block || c.identity} · {c.size}
                  </option>
                ))}
              </Select>
            </div>
            <div className='flex flex-wrap gap-1 items-center'>
              <Button
                type='button'
                size='xs'
                variant={cut.use ? 'main' : 'secondary'}
                aria-pressed={cut.use}
                onClick={() => changeCut({ use: !cut.use })}
              >
                {cut.use ? 'INCLUDED' : 'INCLUDE'}
              </Button>
              Size
              <Input
                className='max-w-20'
                aria-label='Assign size'
                value={cut.size}
                onChange={(e) => changeCut({ size: e.target.value.trim(), pairs: undefined })}
              />
            </div>
            <div className='flex flex-wrap items-center gap-1'>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                disabled={!cut.use}
                onClick={() => setManual(true)}
              >
                MATCH POINTS
              </Button>
              <span>{cut.points.length} vertices</span>
            </div>
          </div>
          <label className='min-w-0'>
            Size order · base {model.sheet.base}
            <Input
              aria-label='Import size order'
              value={contours.order.join(' ')}
              onChange={(e) => changeSet({ ...contours, order: e.target.value.split(/[ ,]/) })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

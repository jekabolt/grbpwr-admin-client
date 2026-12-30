import { useState } from 'react';
import { Button, ChevronDownIcon, Input, Select, ViewSwitch } from 'ui';
import type { GradeDisplay } from './drawing';
import { gridKey, gridLabel, gridPosition, heightSizes, gradeRun, heightCode } from './height-grid';

export type HeightSuggestion = {
  primary: number;
  heights: number[];
  size: string;
  height: number;
  code: string;
};
export type HeightActions = {
  suggested?: HeightSuggestion;
  configure: (primary: number, heights: number[]) => void;
  create: (size: string, height: number, from: string, code: string) => void;
};

export function HeightAxis({ view, disabled = false }: { view: GradeDisplay; disabled?: boolean }) {
  const { scene, active } = view;
  const { series } = scene;
  const grid = series.heightGrid;
  if (!grid) return null;
  const axis = series.gridAxis ?? 'size';
  const pos = gridPosition(grid, active);
  const fixed =
    axis === 'height'
      ? heightSizes(series).map((size) => ({
          value: size,
          key: gridKey(grid, size, pos.height) ?? size,
        }))
      : grid.heights.map((h) => ({
          value: String(h),
          key: gridKey(grid, pos.size, h) ?? grid.cells.find((c) => c.height === h)?.key,
        }));
  return (
    <div
      data-height-axis=''
      className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-hairline px-2 py-1'
    >
      <ViewSwitch
        label='Grading axis'
        value={axis}
        disabled={disabled}
        options={[
          { value: 'size', label: 'SIZE' },
          { value: 'height', label: 'HEIGHT' },
        ]}
        onChange={(v) => view.onGridAxis(v)}
      />
      <Select
        native
        className='ml-auto min-w-0 w-auto'
        aria-label={axis === 'size' ? 'Fixed height' : 'Fixed size'}
        disabled={disabled}
        value={gradeRun(series, active).fixed}
        onChange={(e) => {
          const next = fixed.find((f) => f.value === e.target.value)?.key;
          if (next) view.onSize(next);
        }}
      >
        {fixed.map((f) => (
          <option key={f.value} value={f.value} disabled={!f.key || !scene.rows.has(f.key)}>
            {f.value}
            {axis === 'size' ? ' cm' : ''}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function HeightSetup({ view, actions }: { view: GradeDisplay; actions: HeightActions }) {
  const { heightGrid: grid } = view.scene.sheet;
  const initial = grid ?? actions.suggested;
  const [primary, setPrimary] = useState(initial ? String(initial.primary) : '');
  const [all, setAll] = useState(() => {
    const values = initial?.heights ?? [];
    const target = actions.suggested?.height;
    return target && !values.includes(target)
      ? [...values, target].sort((a, b) => a - b).join(' ')
      : values.join(' ');
  });
  return (
    <div className='flex w-full flex-wrap gap-2 items-end'>
      <label className='grid gap-1 w-20'>
        Base (cm)
        <Input
          className='w-full'
          aria-label='Original height in cm'
          inputMode='numeric'
          disabled={!!grid}
          value={primary}
          onChange={(e) => setPrimary(e.target.value)}
        />
      </label>
      <label className='grid gap-1 min-w-32 flex-1'>
        Heights (cm)
        <Input
          aria-label='Heights including original'
          className='w-full'
          placeholder='164 170 176'
          value={all}
          onChange={(e) => setAll(e.target.value)}
        />
      </label>
      <div className='flex w-full items-center justify-between gap-2'>
        <span className='text-labelColor'>Cuts are added separately.</span>
        <Button
          variant='main'
          size='xs'
          type='button'
          disabled={!primary.trim() || !all.trim()}
          onClick={() => actions.configure(Number(primary), all.trim().split(/[ ,]+/).map(Number))}
        >
          SET HEIGHTS
        </Button>
      </div>
    </div>
  );
}

export function HeightCells({
  view,
  edit,
  actions,
  count,
}: {
  view: GradeDisplay;
  edit: boolean;
  actions: HeightActions;
  count: number;
}) {
  const { scene, active } = view;
  const { series } = scene,
    grid = series.heightGrid!;
  const [expanded, expand] = useState(false);
  const [pending, setPending] = useState<
    | {
        size: string;
        height: number;
        from: string;
        code: string;
      }
    | undefined
  >(() => {
    const target = actions.suggested;
    if (
      !target ||
      target.size !== active ||
      !grid.heights.includes(target.height) ||
      gridKey(grid, active, target.height) ||
      !scene.rows.has(active) ||
      series.sizes.includes(target.code)
    )
      return;
    return { size: active, height: target.height, from: active, code: target.code };
  });
  const pos = gridPosition(grid, active);
  const sizes = heightSizes(series);
  const row = gradeRun(series, active);
  const allowance = pending && scene.sheet.rows.find((r) => r.size === pending.from)?.allowance;
  function cell(size: string, height: number, label: string) {
    const key = gridKey(grid, size, height);
    const title = size + '/' + height;
    return (
      <Button
        key={title}
        type='button'
        size='xs'
        aria-label={(key ? 'Select ' : 'Create ') + title}
        aria-pressed={key === active}
        disabled={key ? !scene.rows.has(key) : !edit || !scene.rows.has(size)}
        variant={key === active ? 'main' : 'secondary'}
        onClick={() => {
          if (key) {
            setPending(undefined);
            view.onSize(key);
            return;
          }
          setPending({
            size,
            height,
            from: pos.size === size ? active : size,
            code: heightCode(series, size, height),
          });
        }}
      >
        {key ? label : '+ ' + label}
      </Button>
    );
  }
  return (
    <div data-height-cells='' data-expanded={expanded}>
      <HeightAxis view={view} />
      <div className='flex flex-wrap gap-1 p-2 grade-height-line'>
        {row.labels.map((label, i) =>
          series.gridAxis === 'height'
            ? cell(pos.size, grid.heights[i], label)
            : cell(label, pos.height, label),
        )}
      </div>
      {expanded && (
        <div className='grade-height-grid overflow-auto overscroll-contain px-2'>
          <table className='w-full text-center'>
            <thead>
              <tr>
                <th>cm</th>
                {sizes.map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.heights.map((h) => (
                <tr key={h}>
                  <th>{h}</th>
                  {sizes.map((s) => (
                    <td key={s}>{cell(s, h, gridKey(grid, s, h) ? '●' : '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className='flex items-center justify-between gap-1 px-2 py-1'>
        <span>
          {gridLabel(series, active)} · {grid.cells.length + sizes.length} /{' '}
          {sizes.length * grid.heights.length}
        </span>
        <Button
          size='xs'
          className='grade-height-expand'
          type='button'
          variant='secondary'
          aria-pressed={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? 'ONE ROW' : 'GRID'}
        </Button>
      </div>
      {pending && edit && (
        <div className='flex flex-wrap items-center gap-1 border-y border-hairline p-2'>
          <b className='w-full'>
            {pending.size}/{pending.height} · COPY CUT{count > 1 ? ' · GROUP ' + count : ''}
            {allowance && (allowance.notchCuts ? ' + STITCHING + NOTCHES' : ' + STITCHING')}
          </b>
          <Select
            native
            className='w-auto'
            aria-label='Copy height from'
            value={pending.from}
            onChange={(e) => setPending({ ...pending, from: e.target.value })}
          >
            {grid.heights
              .map((h) => gridKey(grid, pending.size, h))
              .map(
                (k) =>
                  k &&
                  scene.rows.has(k) && (
                    <option key={k} value={k}>
                      {gridLabel(series, k)}
                    </option>
                  ),
              )}
          </Select>
          <Button
            type='button'
            size='xs'
            disabled={!pending.code.trim()}
            onClick={() => actions.create(pending.size, pending.height, pending.from, pending.code)}
          >
            ADD CUT
          </Button>
          <Button type='button' size='xs' variant='secondary' onClick={() => setPending(undefined)}>
            CANCEL
          </Button>
          <details className='group ml-auto' key={pending.size + '/' + pending.height}>
            <summary className='flex min-h-11 cursor-pointer list-none items-center gap-1 text-labelColor [&::-webkit-details-marker]:hidden'>
              DXF CODE <ChevronDownIcon aria-hidden className='size-3 group-open:rotate-180' />
            </summary>
            <Input
              className='w-24'
              aria-label='Height size code'
              value={pending.code}
              maxLength={16}
              onChange={(e) => setPending({ ...pending, code: e.target.value.toUpperCase() })}
            />
          </details>
        </div>
      )}
    </div>
  );
}

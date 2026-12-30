import { useLayoutEffect, useRef } from 'react';
import { Button, EmptyCell, DataTable, Select, ViewSwitch } from 'ui';
import type { MeasureCheck } from './measurement';
import type { GradeMode } from './rules';
import { signed } from './panels';
export function EdgeRules({
  rows,
  active,
  base,
  side,
  labels,
  mode,
  disabled,
  edit,
  onSide,
  onMode,
  onSize,
  onPoints,
}: {
  rows: MeasureCheck[];
  active: string;
  base: string;
  side: 'before' | 'after';
  labels: Record<'before' | 'after', string>;
  mode: GradeMode;
  disabled: boolean;
  edit?: () => void;
  onSide: (s: 'before' | 'after') => void;
  onMode: (m: GradeMode) => void;
  onSize: (s: string) => void;
  onPoints: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const reveal = () => {
      const row = root.querySelector('[aria-pressed=true]')?.closest('tr');
      if (!row) return;
      const rect = row.getBoundingClientRect(),
        parent = root.getBoundingClientRect();
      const top = parent.top + (root.querySelector('thead')?.clientHeight ?? 0);
      if (rect.top < top) root.scrollTop += rect.top - top;
      else if (rect.bottom > parent.bottom) root.scrollTop += rect.bottom - parent.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(root);
    return () => observer.disconnect();
  }, [active, side]);
  return (
    <section
      className='grade-matrix grade-edge-rules flex min-w-0 min-h-0 flex-col bg-bgColor text-textBaseSize'
      aria-label='Edge length rules'
    >
      <div className='flex items-center gap-1 p-1 border-b border-hairline'>
        <Select
          native
          className='flex-1 w-0 min-w-0'
          value={side}
          aria-label='Selected edge'
          disabled={disabled}
          onChange={(e) => onSide(e.target.value === 'before' ? 'before' : 'after')}
        >
          {(['before', 'after'] as const).map((s) => (
            <option key={s} value={s}>
              {labels[s]}
            </option>
          ))}
        </Select>
        <Button type='button' size='sm' variant='surface' disabled={disabled} onClick={onPoints}>
          POINT X/Y
        </Button>
      </div>
      <div className='flex items-center justify-between px-2 py-1'>
        <ViewSwitch<GradeMode>
          label='Length difference'
          value={mode}
          onChange={onMode}
          disabled={disabled}
          options={[
            { value: 'base', label: 'FROM ' + base },
            { value: 'step', label: 'STEP' },
          ]}
        />
        <span className='text-labelColor'>mm</span>
      </div>
      <div className='overflow-auto min-h-0 flex-1 tabular-nums' ref={list}>
        <DataTable stickyHeader>
          <thead>
            <tr>
              <th>Size</th>
              <th>Length</th>
              <th>{mode === 'base' ? 'From ' + base : 'Step'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const change = mode === 'base' ? r.fromReference : r.step;
              return (
                <tr
                  key={r.key || i}
                  className={r.key === active ? 'bg-pageBg text-highlightColor' : ''}
                >
                  <td>
                    <Button
                      type='button'
                      variant='surface'
                      size='sm'
                      aria-pressed={r.key === active}
                      aria-label={'Measure size ' + r.label}
                      disabled={disabled || !r.selectable}
                      onClick={() => onSize(r.key)}
                    >
                      {r.label}
                    </Button>
                  </td>
                  <td>{r.actual?.toFixed(2) ?? <EmptyCell />}</td>
                  <td>
                    {r.issue ??
                      (r.label === base ? (
                        'Base'
                      ) : change === undefined ? (
                        <EmptyCell />
                      ) : (
                        signed(change)
                      ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </div>
      {edit && (
        <Button
          type='button'
          size='sm'
          className='w-full shrink-0'
          variant='main'
          disabled={disabled}
          onClick={edit}
        >
          CHANGE LENGTH · {rows.find((r) => r.key === active)?.label}
        </Button>
      )}
    </section>
  );
}

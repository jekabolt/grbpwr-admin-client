import { useLayoutEffect, useMemo, useState } from 'react';
import { Command, Fields } from '../contour-controls';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import type { ContourRuler } from './contour-ruler';
import { workingAllowance } from './contour-allowance';

const range = ({ min, max }: { min: number; max: number }) => {
  const a = Number(min.toFixed(2)),
    b = Number(max.toFixed(2));
  return (a === b ? a : a + '–' + b) + ' mm';
};
export type EdgePreview = { before: readonly ShirtPoint[]; after: readonly ShirtPoint[] };

export function EdgeAllowance({
  fixture,
  id,
  line,
  right,
  flip,
  touch,
  preview,
  keep,
  close,
}: {
  fixture: ShirtFixture;
  id: string;
  line: ContourRuler;
  right: boolean;
  flip: () => void;
  touch: boolean;
  preview: (edge?: EdgePreview) => void;
  keep: (delta: number) => void;
  close: () => void;
}) {
  const [value, setValue] = useState('');
  const [narrow, setNarrow] = useState(false);
  const [pad, setPad] = useState<number>();
  const delta = (narrow ? -1 : 1) * Number(value.replace(',', '.'));
  const edge = useMemo(() => {
    try {
      return workingAllowance(fixture, id, { start: line.start.vertex, end: line.end.vertex });
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [fixture, id, line.start.vertex, line.end.vertex]);
  const result = useMemo(() => {
    if ('error' in edge) return { error: edge.error };
    try {
      if (!value.trim()) return { preview: { before: edge.before, after: edge.before } };
      if (!/^\d*([.,]\d{0,2})?$/.test(value.trim())) throw Error('Enter a positive amount in mm.');
      const { after, result } = edge.change(delta);
      return { preview: { before: edge.before, after }, width: range(result) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [value, edge, delta]);
  useLayoutEffect(() => {
    preview(result.preview);
    return () => preview(undefined);
  }, [result, preview]);
  return (
    <div data-edge-allowance='' data-contour-allowance='' className='w-80 max-w-full text-small'>
      <div className='flex justify-between gap-2 border-b border-borderColor p-2'>
        <strong>{line.name} allowance</strong>
        {'current' in edge && <span>{range(edge.current)}</span>}
      </div>
      <div className='flex items-center justify-between gap-1 py-stack'>
        <div className='flex'>
          <Command pressed={!narrow} onClick={() => setNarrow(false)}>
            Widen
          </Command>
          <Command pressed={narrow} onClick={() => setNarrow(true)}>
            Narrow
          </Command>
        </div>
        <Fields
          floating
          items={[
            {
              label: 'mm',
              unit: 'mm',
              value,
              update: setValue,
              switchSign: () => setNarrow((n) => !n),
              invalid: !!result.error,
            },
          ]}
          pad={pad}
          onPad={setPad}
          touch={touch}
          right={right}
          flip={flip}
        />
      </div>
      {result.error ? (
        <div role='alert' className='p-2 text-error'>
          {result.error}
        </div>
      ) : (
        <div className='flex justify-between gap-2 px-2 pb-2 text-labelColor' aria-live='polite'>
          <span>Stitching stays in place</span>
          {result.width && <strong className='text-highlightColor'>{result.width}</strong>}
        </div>
      )}
      <div className='flex justify-between border-t border-borderColor pt-1'>
        <Command onClick={close}>Cancel</Command>
        <Command main disabled={!result.width} onClick={() => keep(delta)}>
          Add to draft
        </Command>
      </div>
    </div>
  );
}

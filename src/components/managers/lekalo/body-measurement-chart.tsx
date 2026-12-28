import { v4 as uuidv4 } from 'uuid';
import { useState } from 'react';
import { Button, DataTable, Input, Text, EmptyCell, Pencil1Icon } from 'ui';
import {
  formatPatternImportDxfPhaseEMeasurementValueV1 as formatLength,
  patternImportDxfPhaseEMillimetresPerUnitV1 as mmPerUnit,
  type PatternImportDxfPhaseEMeasurementUnitV1 as MeasurementUnit,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import type { ShirtBodyRow } from './pom-body-chart';
import type { ShirtMeasurementSpec } from './points-of-measure';

export function BodyMeasurementChart({
  rows,
  sizes,
  unit,
  spec,
  onChange,
}: {
  rows: readonly ShirtBodyRow[];
  sizes: readonly string[];
  unit: MeasurementUnit;
  spec: ShirtMeasurementSpec;
  onChange: (spec: ShirtMeasurementSpec) => void;
}) {
  const [editing, setEditing] = useState<ShirtBodyRow>();
  const [error, setError] = useState('');
  const [hoveredSize, setHoveredSize] = useState<string>();

  function sizeColumn(size: string) {
    return {
      'data-body-size': size,
      'data-column-highlighted': size === hoveredSize || undefined,
    };
  }
  return (
    <section
      aria-label='Body measurement chart'
      className='space-y-2'
      onPointerOver={(event) => {
        if (event.pointerType === 'touch') return;
        const target = event.target;
        const cell =
          target instanceof Element ? target.closest<HTMLElement>('[data-body-size]') : null;
        setHoveredSize(cell?.dataset.bodySize);
      }}
      onPointerLeave={() => setHoveredSize(undefined)}
    >
      <div className='flex items-center justify-between gap-2'>
        <Text component='h3' className='font-bold'>
          Body sizes
        </Text>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-label='Add body measurement'
          onClick={() => {
            setError('');
            setEditing({ key: 'body-' + uuidv4(), label: '', valuesMm: {} });
          }}
        >
          Add measurement
        </Button>
      </div>
      {!rows.length ? (
        <Text component='p' variant='label'>
          Add a body measurement to link a garment spec.
        </Text>
      ) : (
        <DataTable className='[&_[data-column-highlighted]]:bg-highlightColor/8 [&_th[data-column-highlighted]]:text-highlightColor [&_tr:hover>td[data-column-highlighted]]:bg-highlightColor/18'>
          <thead>
            <tr>
              <th scope='col' data-align='left'>
                Measure
              </th>
              {sizes.map((size) => (
                <th key={size} scope='col' {...sizeColumn(size)}>
                  {size}
                </th>
              ))}
              <th scope='col' className='sticky right-0 bg-bgColor'>
                <span className='sr-only'>Edit</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className='hover:bg-pageBg focus-within:bg-pageBg'>
                <th data-align='left' scope='row'>
                  {row.label}
                </th>
                {sizes.map((size) => (
                  <td className='whitespace-nowrap' key={size} {...sizeColumn(size)}>
                    {row.valuesMm[size] === undefined
                      ? <EmptyCell />
                      : formatLength(row.valuesMm[size], unit).formatted}
                  </td>
                ))}
                <td className='sticky right-0 bg-bgColor'>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    className='inline-flex! items-center justify-center @max-[26rem]:size-8 @max-[26rem]:p-0!'
                    aria-label={`Edit ${row.label}`}
                    onClick={() => {
                      setError('');
                      setEditing(row);
                    }}
                  >
                    <Pencil1Icon className='@min-[26rem]:hidden' aria-hidden />
                    <span className='@max-[26rem]:sr-only'>Edit</span>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {editing && (
        <form
          key={editing.key + unit}
          aria-label='Edit body measurement'
          className='grid gap-2 border-t border-borderColor pt-2 text-micro'
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setEditing(undefined);
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const label = String(fields.get('name') ?? '').trim();
            if (
              !label ||
              rows.some(
                (row) => row.key !== editing.key && row.label.toLowerCase() === label.toLowerCase(),
              )
            ) {
              setError('Use a unique measurement name.');
              return;
            }
            const valuesMm = Object.fromEntries(
              sizes.flatMap((size, index) => {
                const value = String(fields.get('value-' + index) ?? '').trim();
                return value ? [[size, Number(value) * mmPerUnit(unit)]] : [];
              }),
            );
            try {
              const row = { key: editing.key, label, valuesMm };
              onChange({
                ...spec,
                bodyRows: [...(spec.bodyRows ?? []).filter(({ key }) => key !== row.key), row],
              });
              setEditing(undefined);
              setError('');
            } catch {
              setError('Check the measurement lengths.');
            }
          }}
        >
          <label className='grid gap-1'>
            Name
            <Input name='name' autoFocus required maxLength={90} defaultValue={editing.label} />
          </label>
          <fieldset className='grid grid-cols-2 gap-2'>
            <legend className='pb-1'>Body lengths ({unit})</legend>
            {sizes.map((size, index) => (
              <label key={size} className='grid gap-1'>
                {size}
                <Input
                  name={'value-' + index}
                  type='number'
                  min={0}
                  step='any'
                  defaultValue={
                    editing.valuesMm[size] === undefined
                      ? ''
                      : Number((editing.valuesMm[size] / mmPerUnit(unit)).toFixed(8))
                  }
                />
              </label>
            ))}
          </fieldset>
          <div className='flex gap-1'>
            <Button type='submit' size='xs' variant='main'>
              Save<span className='sr-only'> body measurement</span>
            </Button>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              onClick={() => setEditing(undefined)}
            >
              Cancel
            </Button>
          </div>
          {error && <span role='alert'>{error}</span>}
        </form>
      )}
    </section>
  );
}

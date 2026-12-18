import { useId, useState, type ChangeEvent } from 'react';
import { Button, CheckboxCommon, Input, Select, Text } from 'ui';
import {
  edgeFinishCatalog,
  edgeFinishKind,
  edgeFinishLabels,
  edgeFinishSchema,
  type ShirtEdgeFinish,
} from './edge-finishing';
import type { ShirtFixture } from './fixture';

export function ShirtEdgeFinishFields({
  piece,
  finishes,
  disabled,
  onChange,
}: {
  piece: ShirtFixture['pieces'][number];
  finishes: readonly ShirtEdgeFinish[];
  disabled: boolean;
  onChange: (value: readonly ShirtEdgeFinish[]) => void;
}) {
  const id = useId();
  const vertices = piece.contours[0].vertices;
  const [edgeId, setEdgeId] = useState(vertices[0]!.vertexId);
  const [kind, setKind] = useState<ShirtEdgeFinish['kind']>('single-hem');
  const [width, setWidth] = useState('10');
  const [foldIn3d, setFoldIn3d] = useState(false);
  const [error, setError] = useState('');
  const selected = Math.max(
    0,
    vertices.findIndex(({ vertexId }) => vertexId === edgeId),
  );
  const from = vertices[selected]!.vertexId;
  const to = vertices[(selected + 1) % vertices.length]!.vertexId;
  const prior = finishes.find((finish) => finish.from === from && finish.to === to);
  const finishDisabled = disabled || Boolean(prior?.waistbandId);

  function save(remove: boolean) {
    try {
      if (prior?.waistbandId) throw new Error('Edit the waistband to change the casing.');
      const next = finishes.filter((finish) => finish.from !== from);
      if (!remove) {
        const finish = edgeFinishSchema.safeParse({
          from,
          to,
          kind,
          widthMm: Number(width),
          foldIn3d: foldIn3d && edgeFinishCatalog[kind].turns ? true : undefined,
        });
        if (!finish.success)
          throw new Error(
            'Enter a valid finish width from 0 to 100 mm. A hem needs a positive width.',
          );
        next.push(finish.data);
      }
      onChange(next);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <details className='border-t border-hairline pt-1'>
      <summary className='cursor-pointer text-micro'>Edge allowance and hem</summary>
      <div className='grid gap-2 pt-2'>
        <Select
          name={`${id}-edge`}
          placeholder='Finish edge'
          value={from}
          disabled={disabled}
          items={vertices.map(({ vertexId, pointMm }, index) => {
            const next = vertices[(index + 1) % vertices.length]!.pointMm;
            const length = Math.hypot(next.x - pointMm.x, next.y - pointMm.y);
            return { value: vertexId, label: `Edge ${index + 1} · ${length.toFixed(1)} mm` };
          })}
          onValueChange={(value) => {
            const applied = finishes.find((finish) => finish.from === value);
            setEdgeId(value);
            setKind(applied?.kind ?? 'single-hem');
            setWidth(String(applied?.widthMm ?? 10));
            setFoldIn3d(Boolean(applied?.foldIn3d));
            setError('');
          }}
        />
        <Select
          name={`${id}-kind`}
          placeholder='Edge finish type'
          value={kind}
          disabled={finishDisabled}
          items={edgeFinishKind.options
            .filter((value) => value !== 'knit-waistband-fold')
            .map((value) => ({ value, label: edgeFinishLabels[value] }))}
          onValueChange={(value) => {
            const type = edgeFinishKind.safeParse(value);
            if (type.success) {
              setKind(type.data);
              setWidth(String(edgeFinishCatalog[type.data].width));
            }
          }}
        />
        <label className='text-micro' htmlFor={`${id}-width`}>
          Width per turn (mm)
          <Input
            name={`${id}-width`}
            type='number'
            min={0}
            max={100}
            step='any'
            value={width}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setWidth(event.target.value)}
            disabled={finishDisabled}
          />
        </label>
        {edgeFinishCatalog[kind].turns > 0 && (
          <label className='flex items-center gap-1 text-micro'>
            <CheckboxCommon
              name={`${id}-fold-3d`}
              checked={foldIn3d}
              onChange={setFoldIn3d}
              disabled={finishDisabled}
            />
            Fold in 3D
          </label>
        )}
        {prior && (
          <Text component='p' size='micro'>
            {prior.waistbandId
              ? 'Edit the waistband to change the casing.'
              : edgeFinishLabels[prior.kind] + ' · ' + prior.widthMm + ' mm'}
          </Text>
        )}
        {error && (
          <Text component='p' role='alert' variant='errorLabel'>
            {error}
          </Text>
        )}
        <div className='flex justify-end gap-2'>
          {prior && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              disabled={finishDisabled}
              onClick={() => save(true)}
            >
              Remove finish
            </Button>
          )}
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={finishDisabled}
            onClick={() => save(false)}
          >
            Apply finish
          </Button>
        </div>
      </div>
    </details>
  );
}

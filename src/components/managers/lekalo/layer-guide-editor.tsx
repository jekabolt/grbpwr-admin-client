import { useId, useState, type ChangeEvent } from 'react';
import { CheckboxCommon, Button, Input, Select, Text } from 'ui';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  inside,
  ptsAttr,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { layerGuidePath, shirtLayerGuideSchema, type ShirtLayerGuide } from './layer-guides';
import { preserveGuideEnds } from './sheet-surfaces';
import { toPieceFraction } from './pattern-marks';
import type { ShirtFixture, ShirtPoint } from './fixture';

type SideDraft = { pieceId: string; points: readonly ShirtPoint[]; guide: string };

export function ShirtLayerGuideEditor({
  fixture,
  selectedPieceId,
  onSave,
  onDelete,
  onClose,
}: {
  fixture: ShirtFixture;
  selectedPieceId?: string;
  onSave: (guide: ShirtLayerGuide) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const aFirst =
    fixture.pieces.find(({ pieceId }) => pieceId === selectedPieceId)?.pieceId ??
    fixture.pieces[0]!.pieceId;
  const bFirst = fixture.pieces.find(({ pieceId }) => pieceId !== aFirst)!.pieceId;
  const [a, setA] = useState<SideDraft>({ pieceId: aFirst, points: [], guide: 'draw' });
  const [b, setB] = useState<SideDraft>({ pieceId: bFirst, points: [], guide: 'draw' });
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState('');
  const [stations, setStations] = useState('7');
  const [stage, setStage] = useState('finish');
  const [holdBacking, setHoldBacking] = useState(false);
  const [stageA, setStageA] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const nameOf = (pieceId: string) => fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
  const items = fixture.pieces.map(({ pieceId }) => ({ value: pieceId, label: nameOf(pieceId) }));
  const clear = () => {
    setEditing(undefined);
    setName('');
    setStage('finish');
    setHoldBacking(false);
    setStageA(false);
    setA((side) => ({ ...side, points: [], guide: 'draw' }));
    setB((side) => ({ ...side, points: [], guide: 'draw' }));
  };
  return (
    <div className='h-full overflow-auto bg-bgColor px-2 pb-14 pt-2'>
      <form
        className='space-y-2'
        aria-label='Layer guide editor'
        onSubmit={(event) => {
          event.preventDefault();
          const end = (side: SideDraft) => ({
            pieceId: side.pieceId,
            points: side.points.map((p) =>
              toPieceFraction(fixture.pieces.find(({ pieceId }) => pieceId === side.pieceId)!, p),
            ),
          });
          try {
            const parsed = shirtLayerGuideSchema.safeParse({
              id: editing ?? crypto.randomUUID(),
              name,
              a: end(a),
              b: end(b),
              stations: Number(stations),
              afterSeamId: stage === 'finish' ? undefined : stage,
              holdBacking: holdBacking ? true : undefined,
              stageA: stageA ? true : undefined,
            });
            if (!parsed.success)
              throw new Error(
                'Choose two pieces, pick at least two points per guide and use at least two stitches.',
              );
            onSave(preserveGuideEnds(fixture, parsed.data));
            setSaved(parsed.data.name + ' saved');
            setError('');
            clear();
          } catch (reason) {
            setSaved('');
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
      >
        <div className='flex flex-wrap items-end gap-2'>
          <label className='min-w-36 flex-1 text-micro' htmlFor={id + '-name'}>
            Join name
            <Input
              id={id + '-name'}
              name={id + '-name'}
              required
              maxLength={80}
              value={name}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
            />
          </label>
          <label className='w-20 text-micro' htmlFor={id + '-stations'}>
            Stitches
            <Input
              id={id + '-stations'}
              name={id + '-stations'}
              type='number'
              min={2}
              step={1}
              required
              value={stations}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setStations(event.target.value)}
            />
          </label>
          <div className='min-w-44 flex-1'>
            <Select
              name={id + '-stage'}
              placeholder='Attach after'
              value={stage}
              items={[
                { value: 'finish', label: 'After assembly' },
                ...fixture.seams.map(({ id, name, operationNumber }) => ({
                  value: id,
                  label: `${operationNumber} · ${name}`,
                })),
              ]}
              onValueChange={setStage}
            />
          </div>
          <label className='flex items-center gap-1 self-center text-micro'>
            <CheckboxCommon
              checked={holdBacking}
              onChange={(nextChecked) => setHoldBacking(nextChecked)}
            />
            Hold B until sewn
          </label>
          <label className='flex items-center gap-1 self-center text-micro'>
            <CheckboxCommon checked={stageA} onChange={(nextChecked) => setStageA(nextChecked)} />
            Exclude A from contact until sewn
          </label>
        </div>
        <div className='grid gap-2 md:grid-cols-2'>
          {(
            [
              [a, setA, 'A'],
              [b, setB, 'B'],
            ] as const
          ).map(([side, setSide, label]) => {
            const piece = fixture.pieces.find(({ pieceId }) => pieceId === side.pieceId)!;
            const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
            const { minX, minY, maxX, maxY } = piece.cameraMm;
            const internal =
              fixture.pieceFeatures.get(
                patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey),
              )?.internal ?? [];
            const points = side.points;
            return (
              <div key={label} className='min-w-0 space-y-1 border border-hairline p-2'>
                <Select
                  name={id + '-piece-' + label}
                  placeholder={`Layer ${label}`}
                  value={side.pieceId}
                  items={items}
                  onValueChange={(pieceId) => setSide({ pieceId, points: [], guide: 'draw' })}
                />
                <Select
                  name={id + '-guide-' + label}
                  placeholder={`Guide ${label}`}
                  value={side.guide}
                  items={[
                    { value: 'draw', label: 'Draw a guide' },
                    ...internal.flatMap((line, i) =>
                      line.pts.length >= 2 && line.pts.length <= 256
                        ? [{ value: String(i), label: line.label || `Internal line ${i + 1}` }]
                        : [],
                    ),
                  ]}
                  onValueChange={(guide) => {
                    if (guide === 'draw') setSide({ ...side, guide });
                    else setSide({ ...side, guide, points: internal[Number(guide)]!.pts });
                  }}
                />
                <svg
                  role='img'
                  aria-label={`Plot guide ${label}`}
                  className='h-40 w-full cursor-crosshair bg-pageBg'
                  viewBox={`${minX - 10} ${-maxY - 10} ${maxX - minX + 20} ${maxY - minY + 20}`}
                  onPointerDown={(event) => {
                    const matrix = event.currentTarget.getScreenCTM();
                    if (event.button !== 0 || !matrix) return;
                    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(
                      matrix.inverse(),
                    );
                    const point = { x: local.x, y: -local.y };
                    if (inside(point, ring) && points.length < 256)
                      setSide({ ...side, guide: 'draw', points: [...points, point] });
                  }}
                >
                  <polygon
                    points={ptsAttr(ring)}
                    fill='var(--color-bgColor)'
                    stroke='var(--color-textColor)'
                    vectorEffect='non-scaling-stroke'
                  />
                  <polyline
                    points={ptsAttr(points)}
                    fill='none'
                    stroke='var(--color-highlightColor)'
                    strokeWidth={2}
                    vectorEffect='non-scaling-stroke'
                  />
                  {!!points.length && (
                    <circle
                      cx={points[0]!.x}
                      cy={-points[0]!.y}
                      r={3}
                      fill='var(--color-highlightColor)'
                    />
                  )}
                </svg>
                <div className='flex flex-wrap items-center justify-between gap-1'>
                  <Text component='span' size='micro'>
                    {points.length
                      ? points.length + ' points'
                      : 'Click the piece to draw the guide'}
                  </Text>
                  <div className='flex flex-wrap gap-1'>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={!points.length}
                      onClick={() =>
                        setSide({ ...side, guide: 'draw', points: points.slice(0, -1) })
                      }
                    >
                      Remove last point
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={points.length < 2}
                      onClick={() =>
                        setSide({ ...side, guide: 'draw', points: [...points].reverse() })
                      }
                    >
                      Reverse {label}
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={!points.length}
                      onClick={() => setSide({ ...side, guide: 'draw', points: [] })}
                    >
                      Clear {label}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {error && (
          <Text component='p' role='alert' variant='errorLabel'>
            {error}
          </Text>
        )}
        {saved && (
          <Text component='p' role='status' size='micro'>
            {saved}
          </Text>
        )}
        <div className='flex gap-2'>
          <Button type='submit' size='xs' variant='main'>
            Save layer join
          </Button>
          <Button type='button' size='xs' variant='secondary' onClick={onClose}>
            Done
          </Button>
        </div>
      </form>
      {!!fixture.layerGuides?.length && (
        <ul
          aria-label='Saved layer joins'
          className='mt-3 divide-y divide-hairline border-t border-hairline'
        >
          {fixture.layerGuides.map((guide) => (
            <li className='flex items-center gap-2 py-1' key={guide.id}>
              <div className='flex-1 text-micro'>
                {guide.name} · {nameOf(guide.a.pieceId)} / {nameOf(guide.b.pieceId)}
              </div>
              <Button
                type='button'
                size='xs'
                variant='underline'
                onClick={() => {
                  setEditing(guide.id);
                  setName(guide.name);
                  setStagesFrom(guide);
                  setA({
                    pieceId: guide.a.pieceId,
                    guide: 'draw',
                    points: layerGuidePath(fixture, guide.a),
                  });
                  setB({
                    pieceId: guide.b.pieceId,
                    guide: 'draw',
                    points: layerGuidePath(fixture, guide.b),
                  });
                }}
              >
                Edit
              </Button>
              <Button
                type='button'
                size='xs'
                variant='underline'
                onClick={() => {
                  try {
                    onDelete(guide.id);
                    if (editing === guide.id) clear();
                  } catch (reason) {
                    setError(reason instanceof Error ? reason.message : String(reason));
                  }
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  function setStagesFrom(guide: ShirtLayerGuide) {
    setStations(String(guide.stations));
    setStage(guide.afterSeamId ?? 'finish');
    setHoldBacking(Boolean(guide.holdBacking));
    setStageA(Boolean(guide.stageA));
  }
}

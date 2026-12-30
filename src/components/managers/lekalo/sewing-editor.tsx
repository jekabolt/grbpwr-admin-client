import { v4 as uuidv4 } from 'uuid';
import { seamEdgeStops } from './seam-span';
import { proportionalSewingPlan, resolveProportionalSeam } from './multi-edge-sewing';
import { useEffect, useId, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input, Select, Text } from 'ui';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  previewShirtSeamSpan,
  previewShirtStitchingSide,
  proportionalSewingContour,
  shirtConstructionFeatures,
  shirtStitchingContour,
  type ShirtCustomSeam,
  type ShirtSeamSpan,
} from './sewing';

export type SewingMode = 'segment' | 'free' | 'multi';
type SideDraft = {
  pieceId: string;
  from?: string;
  to?: string;
  crossesOrigin?: boolean;
  trim?: ShirtSeamSpan['trim'];
  walkBackward?: true;
};
type Piece = ShirtFixture['pieces'][number];

function spanWithEndpoints(side: SideDraft): ShirtSeamSpan | undefined {
  return side.from && side.to
    ? {
        pieceId: side.pieceId,
        from: side.from,
        to: side.to,
        crossesOrigin: side.crossesOrigin,
        trim: side.trim,
        walkBackward: side.walkBackward,
      }
    : undefined;
}

function plot(points: readonly ShirtPoint[]) {
  return points.map(({ x, y }) => `${x},${-y}`).join(' ');
}

export function ShirtSewingEditor({
  mode,
  fixture,
  selectedPieceId,
  editingSeam,
  customSeam,
  onSave,
  onClose,
}: {
  mode: SewingMode;
  fixture: ShirtFixture;
  selectedPieceId?: string;
  editingSeam?: ShirtFixture['seams'][number];
  customSeam?: ShirtCustomSeam;
  onSave: (seam: ShirtCustomSeam) => void;
  onClose: () => void;
}) {
  const id = useId();
  const first =
    fixture.pieces.find(({ pieceId }) => pieceId === selectedPieceId) ?? fixture.pieces[0]!;
  const second = fixture.pieces.find(({ pieceId }) => pieceId !== first.pieceId) ?? first;
  const preserveBaseGeometry = Boolean(
    editingSeam && (!customSeam || customSeam.preserveBaseGeometry),
  );
  const [chains, setChains] = useState<[SideDraft[], SideDraft[]]>(() => {
    if (customSeam)
      return [
        [customSeam.a, ...(customSeam.aTail ?? [])],
        [customSeam.b, ...(customSeam.bTail ?? [])],
      ];
    if (editingSeam) {
      const draft = (side: typeof editingSeam.sideA): SideDraft => ({
        pieceId: side.pieceId,
        from: side.vertexIds[0],
        to: side.vertexIds.at(-1),
        trim: side.trim,
      });
      return [[draft(editingSeam.sideA)], [draft(editingSeam.sideB)]];
    }
    return [[{ pieceId: first.pieceId }], [{ pieceId: second.pieceId }]];
  });
  const [slot, setSlot] = useState<[number, number]>([0, 0]);
  const history = useRef<{ chains: typeof chains; slot: typeof slot }[]>([]);
  const shiftChain = useRef(false);
  const shiftHeld = useRef(false);
  const sides = [chains[0][slot[0]]!, chains[1][slot[1]]!] as const;
  const [name, setName] = useState(editingSeam?.name ?? '');
  const [direction, setDirection] = useState<'same' | 'reversed'>(
    editingSeam?.direction ?? 'reversed',
  );
  const [stitchOn, setStitchOn] = useState<NonNullable<ShirtCustomSeam['stitchOn']>>(
    customSeam?.stitchOn ?? editingSeam?.stitchOn ?? 'sewing',
  );
  const [error, setError] = useState('');
  const items = fixture.pieces.map(({ pieceId }) => ({
    value: pieceId,
    label: fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
  }));
  function changeChain(index: number, next: SideDraft[]) {
    history.current.push({ chains, slot });
    setChains((current) => (index === 0 ? [next, current[1]] : [current[0], next]));
  }

  function selectSlot(index: number, value: number) {
    setSlot((current) => (index === 0 ? [value, current[1]] : [current[0], value]));
  }

  function write(index: number, draft: SideDraft) {
    changeChain(
      index,
      chains[index]!.map((span, i) => (i === slot[index] ? draft : span)),
    );
  }

  function undoSpan() {
    const previous = history.current.pop();
    if (!previous) return;
    setChains(previous.chains);
    setSlot(previous.slot);
    setError('');
  }

  function chooseSpan(index: number, draft: SideDraft, extend: boolean) {
    if (extend) {
      shiftChain.current = true;
      if (sides[index]?.to) {
        const nextSlot = chains[1].length;
        if (nextSlot >= 16) {
          setError('Use up to 16 spans per side.');
          return;
        }
        changeChain(index, [...chains[1], draft]);
        selectSlot(index, nextSlot);
        return;
      }
    }
    write(index, draft);
  }

  function extendingShiftChain(index: number, held: boolean) {
    return (
      index === 1 && held && !editingSeam && mode !== 'multi' && chains[0].every(spanWithEndpoints)
    );
  }

  function save(shortcut: boolean) {
    const [chainA, chainB] = chains.map((chain) => chain.map(spanWithEndpoints));
    if (
      !chainA?.every((span) => span !== undefined) ||
      !chainB?.every((span) => span !== undefined)
    ) {
      setError('Choose both endpoints of every seam span.');
      return;
    }
    const [a, ...aTail] = chainA;
    const [b, ...bTail] = chainB;
    if (!a || !b) return;
    try {
      const proportional = customSeam?.proportional;
      const spanLengthKeys = (run: readonly ShirtSeamSpan[]) => run.map(({ pieceId, from, to, crossesOrigin, trim }) =>
        [pieceId, from, to, Boolean(crossesOrigin), trim?.[0] ?? 0, trim?.[1] ?? 0]);
      const geometryChanged = customSeam && (stitchOn !== (customSeam.stitchOn ?? 'sewing') ||
        JSON.stringify([spanLengthKeys(chainA), spanLengthKeys(chainB)]) !==
        JSON.stringify([spanLengthKeys([customSeam.a, ...(customSeam.aTail ?? [])]), spanLengthKeys([customSeam.b, ...(customSeam.bTail ?? [])])]));
      const newRatio = proportional && geometryChanged && proportionalSewingPlan(fixture,
        resolveProportionalSeam(fixture, [chainA, chainB], direction, stitchOn)).ratio;
      onSave({
        id: editingSeam?.id ?? uuidv4(),
        name: name.trim() || (shortcut ? `Seam ${fixture.seams.length + 1}` : ''),
        direction,
        stitchOn,
        proportional,
        constructionRole: geometryChanged ? undefined : customSeam?.constructionRole,
        plannedRatio: newRatio || customSeam?.plannedRatio,
        equalLength: newRatio && newRatio !== 1 ? undefined : customSeam?.equalLength,
        a,
        b,
        aTail: aTail.length ? aTail : undefined,
        bTail: bTail.length ? bTail : undefined,
        pressFlat: editingSeam?.pressFlat,
        allowancePress: editingSeam?.allowancePress, sectionEase: editingSeam?.sectionEase,
        ...(preserveBaseGeometry ? { preserveBaseGeometry: true } : {}),
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  useEffect(() => {
    function holdShift(event: KeyboardEvent) {
      if (event.key === 'Shift') shiftHeld.current = true;
    }
    function finishShiftChain(event: KeyboardEvent) {
      if (event.key !== 'Shift' || event.shiftKey) return;
      shiftHeld.current = false;
      if (!shiftChain.current) return;
      shiftChain.current = false;
      if (chains.every((chain) => chain.every(spanWithEndpoints))) save(true);
    }
    function forgetShift() {
      shiftChain.current = false;
      shiftHeld.current = false;
    }
    window.addEventListener('keydown', holdShift);
    window.addEventListener('keyup', finishShiftChain);
    window.addEventListener('blur', forgetShift);
    return () => {
      window.removeEventListener('keydown', holdShift);
      window.removeEventListener('keyup', finishShiftChain);
      window.removeEventListener('blur', forgetShift);
    };
  });

  function selectPoint(
    event: PointerEvent<SVGSVGElement>,
    index: number,
    piece: Piece,
    sewingContour: readonly ShirtPoint[] | undefined,
  ) {
    if (event.button !== 0) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const vertices = piece.contours[0].vertices;
    const scale = Math.hypot(matrix.a, matrix.b);
    const point = { x: p.x, y: -p.y };
    let closest = 0;
    let distance = Number.POSITIVE_INFINITY;
    for (const [i, { pointMm }] of vertices.entries()) {
      const current =
        mode === 'segment'
          ? distanceToPolyline(
              point,
              [pointMm, vertices[(i + 1) % vertices.length]!.pointMm],
              false,
            )
          : Math.hypot(point.x - pointMm.x, point.y - pointMm.y);
      if (current < distance) {
        closest = i;
        distance = current;
      }
    }
    if (
      distance * scale > 12 &&
      !(sewingContour && distanceToPolyline(point, sewingContour, true) * scale <= 12)
    )
      return;
    event.currentTarget.focus();
    setError('');
    const vertexId = vertices[closest]!.vertexId;
    const side = sides[index]!;
    const extend = extendingShiftChain(index, event.shiftKey);
    if (mode === 'segment') {
      const stops = seamEdgeStops(piece);
      const nextStop = stops.findIndex((value) => value > closest);
      const start = nextStop < 0 ? stops.at(-1)! : stops[nextStop - 1]!;
      const end = nextStop < 0 ? 0 : stops[nextStop]!;
      chooseSpan(
        index,
        {
          pieceId: piece.pieceId,
          from: vertices[start]!.vertexId,
          to: vertices[end]!.vertexId,
          crossesOrigin: nextStop < 0,
        },
        extend,
      );
    } else {
      if (side.from === vertexId && !side.to) {
        setError('Choose a different point to finish the span.');
        return;
      }
      chooseSpan(
        index,
        side.from && !side.to
          ? { ...side, trim: undefined, to: vertexId }
          : { pieceId: piece.pieceId, from: vertexId },
        extend,
      );
    }
  }

  return (
    <form
      className='flex h-full min-h-0 flex-col bg-bgColor pb-12'
      aria-label='Sewing editor'
      onSubmit={(event) => {
        event.preventDefault();
        save(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
          return;
        }
        const target = event.target as Element;
        if (
          target.closest(
            'input,textarea,select,[contenteditable],[role="combobox"],[role="listbox"]',
          )
        )
          return;
        const undo =
          !event.altKey &&
          !event.shiftKey &&
          (event.ctrlKey || event.metaKey) &&
          (event.code === 'KeyZ' || event.key.toLowerCase() === 'z');
        if (!undo && event.key !== 'Delete' && event.key !== 'Backspace') return;
        event.preventDefault();
        event.stopPropagation();
        undoSpan();
      }}
    >
      <div className='flex flex-wrap items-end gap-2 border-b border-hairline p-2'>
        <Button type='button' size='xs' variant='secondary' disabled={!history.current.length}
          onClick={undoSpan}>Undo span</Button>
        <label className='min-w-32 flex-1 text-micro' htmlFor={`${id}-name`}>
          Seam name
          <Input
            name={`${id}-name`}
            required
            maxLength={70}
            value={name}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
          />
        </label>
        <Select
          name={`${id}-direction`}
          aria-label='Seam direction'
          placeholder='Seam direction'
          value={direction}
          items={[
            { value: 'same', label: 'Same' },
            { value: 'reversed', label: 'Reversed' },
          ]}
          onValueChange={(value) => setDirection(value === 'same' ? 'same' : 'reversed')}
        />
        <div className='w-32'>
          <Text component='p' size='micro'>
            Stitch path
          </Text>
          <Select
            name={`${id}-stitch-path`}
            placeholder='Stitch path'
            size='sm'
            value={stitchOn}
            items={[
              { value: 'sewing', label: 'Sewing lines' },
              { value: 'cut', label: 'Cut edges' },
            ]}
            onValueChange={(value) => {
              if (value === 'sewing' || value === 'cut') setStitchOn(value);
            }}
          />
        </div>
      </div>
      <div className='grid min-h-0 flex-1 grid-cols-2 divide-x divide-hairline'>
        {sides.map((side, index) => {
          const piece = fixture.pieces.find(({ pieceId }) => pieceId === side.pieceId)!;
          const { minX, minY, maxX, maxY } = piece.cameraMm;
          const pad = 15;
          const corner = piece.contours[0].vertices;
          const proportional = customSeam?.proportional;
          const sewingContour = proportional ? proportionalSewingContour(fixture, piece.pieceId, stitchOn) :
            shirtStitchingContour(fixture, piece.pieceId);
          const notches = shirtConstructionFeatures(fixture, piece.pieceId)?.notches ?? [];
          const span = spanWithEndpoints(side);
          const preview =
            preserveBaseGeometry && editingSeam
              ? previewShirtStitchingSide(
                  fixture,
                  index ? editingSeam.sideB : editingSeam.sideA,
                  stitchOn,
                )
              : span
                ? previewShirtSeamSpan(fixture, span, stitchOn, proportional)
                : undefined;
          const reverseChain = index === 1 && direction === 'reversed';
          const marker = proportional && preview
            ? preview.samples.at(Boolean(side.walkBackward) !== reverseChain ? -1 : 0)
            : stitchOn === 'sewing' && preview
              ? preview.samples.at(preview.vertexIds[0] === side.from ? 0 : -1)
              : corner.find(({ vertexId }) => vertexId === side.from)?.pointMm;
          const label = index ? 'Side B' : 'Side A';
          const order = chains[index]!.map((_, i) => i);
          if (proportional && reverseChain) order.reverse();
          return (
            <div key={label} className='flex min-h-0 min-w-0 flex-col'>
              <div className='p-2'>
                {(mode === 'multi' || chains[index]!.length > 1 ||
                  (index === 1 && !editingSeam && span && chains[0].every(spanWithEndpoints))) && (
                  <div role='group' className='flex flex-wrap gap-1 pb-1' aria-label={`${label} sewing spans`}>
                    {order.map((i, traversalIndex) => (
                      <Button
                        type='button'
                        key={i}
                        size='xs'
                        variant={i === slot[index] ? 'main' : 'secondary'}
                        onClick={() => selectSlot(index, i)}
                        aria-label={`${label} span ${traversalIndex + 1}`}
                        aria-pressed={i === slot[index]}
                      >
                        {traversalIndex + 1}
                      </Button>
                    ))}
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      aria-label={`Add span to ${label}`}
                      disabled={!span || chains[index]!.length >= 16}
                      onClick={() => {
                        changeChain(index, [...chains[index]!, { pieceId: side.pieceId }]);
                        selectSlot(index, chains[index]!.length);
                      }}
                    >
                      Add span
                    </Button>
                    {chains[index]!.length > 1 && (
                      <Button
                        type='button'
                        size='xs'
                        variant='underline'
                        aria-label={`Remove span from ${label}`}
                        onClick={() => {
                          changeChain(
                            index,
                            chains[index]!.filter((_, i) => i !== slot[index]),
                          );
                          selectSlot(index, Math.max(0, slot[index]! - 1));
                        }}
                      >
                        Remove span
                      </Button>
                    )}
                  </div>
                )}
                <Select
                  name={`${id}-${index}`}
                  placeholder={label}
                  aria-label={label}
                  fullWidth
                  disabled={preserveBaseGeometry}
                  value={side.pieceId}
                  items={items}
                  onValueChange={(pieceId) =>
                    chooseSpan(index, { pieceId }, extendingShiftChain(index, shiftHeld.current))
                  }
                />
                {mode !== 'segment' && !preserveBaseGeometry && (
                  <details className='pt-1 text-micro'>
                    <summary className='cursor-pointer'>Exact endpoints</summary>
                    <div className='grid grid-cols-2 gap-1 pt-1'>
                      {(['from', 'to'] as const).map((field) => (
                        <Select
                          key={field}
                          name={`${id}-${index}-${field}`}
                          placeholder={`${label} ${field}`}
                          value={side[field]}
                          onValueChange={(vertexId) => write(index, { ...side, [field]: vertexId })}
                          items={corner.map(({ vertexId, pointMm }, pointIndex) => ({
                            value: vertexId,
                            label: `Point ${pointIndex + 1} · ${pointMm.x.toFixed(1)}, ${pointMm.y.toFixed(1)} mm`,
                          }))}
                        />
                      ))}
                    </div>
                  </details>
                )}
                {preview && (
                  <div className='flex items-center justify-between gap-2 pt-1'>
                    <Text component='p' size='micro'>
                      {preview.lengthMm.toFixed(1)} mm
                    </Text>
                    {(mode === 'multi' || chains[index]!.length > 1) && (
                      <Button
                        type='button'
                        size='xs'
                        variant='underline'
                        aria-pressed={Boolean(side.walkBackward)}
                        onClick={() =>
                          write(index, {
                            ...side,
                            walkBackward: side.walkBackward ? undefined : true,
                          })
                        }
                      >
                        Reverse span
                      </Button>
                    )}
                    {mode !== 'segment' && !preserveBaseGeometry && (
                      <Button
                        type='button'
                        size='xs'
                        variant='underline'
                        aria-label={`Other arc for ${label}`}
                        onClick={() =>
                          write(index, { ...side, crossesOrigin: !side.crossesOrigin })
                        }
                      >
                        Other arc
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <svg
                role='img'
                aria-label={`Choose edge for ${label}`}
                tabIndex={preserveBaseGeometry ? undefined : 0}
                className='min-h-0 flex-1 cursor-crosshair bg-pageBg'
                viewBox={`${minX - pad} ${-maxY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`}
                onPointerDown={
                  preserveBaseGeometry
                    ? undefined
                    : (event) =>
                        selectPoint(
                          event,
                          index,
                          piece,
                          stitchOn === 'sewing' ? sewingContour : undefined,
                        )
                }
              >
                <polygon
                  points={plot(corner.map(({ pointMm }) => pointMm))}
                  fill='var(--color-bgColor)'
                  stroke='var(--color-textColor)'
                  vectorEffect='non-scaling-stroke'
                />
                <g aria-hidden='true' fill='none' pointerEvents='none'>
                  {sewingContour && (
                    <polygon
                      data-shirt-stitching-contour=''
                      points={plot(sewingContour)}
                      stroke='var(--color-labelColor)'
                      strokeDasharray='2 3'
                      vectorEffect='non-scaling-stroke'
                    />
                  )}
                  {notches.map(({ seg }, notchIndex) => (
                    <polyline
                      key={notchIndex}
                      data-shirt-sewing-notch=''
                      points={plot(seg)}
                      stroke='var(--color-textColor)'
                      strokeWidth={1.75}
                      vectorEffect='non-scaling-stroke'
                    />
                  ))}
                </g>
                {preview && (
                  <polyline
                    data-shirt-selected-stitch-path={stitchOn}
                    points={plot(preview.samples)}
                    fill='none'
                    stroke='var(--color-highlightColor)'
                    strokeWidth={3}
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                {marker && (
                  <circle cx={marker.x} cy={-marker.y} r={4} fill='var(--color-highlightColor)' />
                )}
              </svg>
            </div>
          );
        })}
      </div>
      {error && (
        <Text component='p' role='alert' variant='errorLabel' className='px-2'>
          {error}
        </Text>
      )}
      <div className='flex justify-end gap-2 border-t border-hairline p-2'>
        <Button type='button' size='xs' variant='secondary' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' size='xs' variant='main'>
          {editingSeam ? 'Save seam' : 'Add to Assembly Order'}
        </Button>
      </div>
    </form>
  );
}

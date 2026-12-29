import { v4 as uuidv4 } from 'uuid';
import { useMemo, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input } from 'ui';
import { distanceToPolyline, pathOf, pointAt } from 'lib/grade-map/geom';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { initialClothFold, clothFoldSchema, type ClothFold } from './cloth-fold';
import {
  markPath,
  maximumPatternMarkPoints,
  fromPieceFraction,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';
import { shirtConstructionFeatures } from './sewing';
import { guideTranslation, preFoldGuides, sameGuide, withSavedGuides } from './pre-fold-guides';

export function PreFoldIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      strokeLinejoin='round'
    >
      <path d='M1 15h13a2.5 2.5 0 0 0 0-5H5l2 2M5 10l2-2M3 5Q8 0 14 6M11 6h3V3' />
    </svg>
  );
}

type Guide = { pieceId: string; path: readonly ShirtPoint[]; saved?: PatternMark };
export function usePreFold(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  write: (next: readonly PatternMark[]) => void,
) {
  const [active, setActive] = useState(false);
  const [joining, setJoining] = useState(false);
  const [selection, setSelection] = useState<Guide>();
  const [draft, setDraft] = useState<{ source?: PatternMark; values: ClothFold }>();
  const [error, setError] = useState('');
  const guides = useMemo(
    () =>
      !active
        ? []
        : fixture.pieces.flatMap(({ pieceId }): Guide[] => {
            const own = marks.filter((m) => m.pieceId === pieceId);
            const imported = preFoldGuides(
              (shirtConstructionFeatures(fixture, pieceId)?.internal ?? [])
                .filter((l) => !l.closed)
                .map((l) => l.pts),
            );
            const drawn = own
              .filter(
                (m) =>
                  !m.clothFold &&
                  !m.iron &&
                  !m.skipFitting &&
                  !m.meshMm &&
                  !m.hold &&
                  !m.reinforcement &&
                  !m.stitchMm &&
                  !m.lacing &&
                  (m.mode === 'line' || m.mode === 'curve'),
              )
              .map((m) => markPath(fixture, m));
            return withSavedGuides(
              [...imported, ...drawn],
              own.filter((m) => m.clothFold?.preFold),
              (mark) => markPath(fixture, mark),
            ).map((g) => ({ pieceId, ...g }));
          }),
    [active, fixture, marks],
  );
  // A line can move in the list after undo. Track its piece and geometry.
  const restored = selection?.saved
    ? guides.findIndex((g) => g.saved?.id === selection.saved!.id)
    : -1;
  const chosen =
    restored >= 0
      ? restored
      : selection
        ? guides.findIndex(
            (g) => g.pieceId === selection.pieceId && sameGuide(g.path, selection.path),
          )
        : -1;
  const line = guides[chosen];
  // Undo and redo replace the saved operation while its settings stay open.
  // Never apply edits made against a previous version to the restored one.
  const settings =
    draft && draft.source === line?.saved
      ? draft.values
      : line?.saved?.clothFold ?? initialClothFold;
  function setSettings(values: ClothFold) {
    setDraft({ source: line?.saved, values });
  }
  const sequence = marks.filter((m) => m.clothFold?.preFold);
  // Both outlines select the same operation. A second operation must not
  // silently take over a line already assigned to the inner ply.
  const owner = useMemo(() => {
    const linked = new Map<number, number>();
    guides.forEach((g, index) => {
      const inner = g.saved?.clothFold?.innerLayer;
      if (!inner) return;
      const piece = fixture.pieces.find((p) => p.pieceId === inner.pieceId);
      if (!piece) return;
      const path = inner.points.map((p) => fromPieceFraction(piece, p));
      guides.forEach((mate, i) => {
        if (mate.pieceId === piece.pieceId && sameGuide(mate.path, path)) linked.set(i, index);
      });
    });
    return linked;
  }, [fixture, guides]);
  function select(i: number, fromSequence = false) {
    setError('');
    const mate = guides[i];
    if (!mate) {
      setJoining(false);
      setError('missing line');
      return;
    }
    if (!fromSequence && joining && line) {
      const piece = fixture.pieces.find((p) => p.pieceId === mate.pieceId);
      if (
        !piece ||
        line.pieceId === mate.pieceId ||
        mate.saved ||
        (owner.has(i) && owner.get(i) !== chosen)
      ) {
        setError('pick another layer');
        return;
      }
      if (!guideTranslation(line.path, mate.path)) {
        setError('lines differ');
        return;
      }
      setSettings({
        ...settings,
        innerLayer: {
          pieceId: mate.pieceId,
          points: mate.path.map((p) => toPieceFraction(piece, p)),
        },
      });
      setJoining(false);
      return;
    }
    const main = owner.get(i) ?? i;
    setJoining(false);
    setSelection(guides[main]);
    setDraft(undefined);
  }
  function close() {
    setJoining(false);
    setActive(false);
    setSelection(undefined);
    setDraft(undefined);
    setError('');
  }
  function save(remove = false) {
    const piece = fixture.pieces.find((p) => p.pieceId === line?.pieceId);
    if (!line || !piece) return;
    if (line.path.length > maximumPatternMarkPoints) {
      setError('too many points');
      return;
    }
    const fold = clothFoldSchema.safeParse({ ...settings, preFold: true, beforeSewing: true });
    if (!remove && !fold.success) {
      setError('check values');
      return;
    }
    try {
      const id = line.saved?.id ?? uuidv4();
      const next: PatternMark = line.saved
        ? { ...line.saved, clothFold: fold.data }
        : {
            id,
            pieceId: line.pieceId,
            mode: 'line',
            text: 'pre-fold',
            guideline: true,
            foldGuide: true,
            points: line.path.map((p) => toPieceFraction(piece, p)),
            clothFold: fold.data,
          };
      write(
        remove
          ? marks.filter((m) => m.id !== id)
          : line.saved
            ? marks.map((m) => (m.id === id ? next : m))
            : [...marks, next],
      );
      setError('');
      setJoining(false);
      setDraft(undefined);
      if (remove) setSelection(undefined);
    } catch {
      setError('save failed');
    }
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !active ||
      event.button !== 0 ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      !(event.target instanceof Element)
    )
      return false;
    const group = event.target.closest<SVGGElement>(
      '[data-cad-zero-connect-piece-foreground],[data-cad-zero-connect-piece]',
    );
    const matrix = group?.getScreenCTM();
    if (!matrix || !group) return false;
    const id =
      event.target.closest('[data-turn-piece]')?.getAttribute('data-turn-piece') ??
      group.getAttribute('data-cad-zero-connect-piece');
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    let nearest = -1,
      distance = 6 / Math.hypot(matrix.a, matrix.b);
    guides.forEach((g, i) => {
      if (g.pieceId !== id) return;
      const d = distanceToPolyline({ x: point.x, y: -point.y }, g.path, false);
      if (d <= distance) {
        distance = d;
        nearest = i;
      }
    });
    if (nearest < 0) return false;
    event.preventDefault();
    event.stopPropagation();
    select(nearest);
    return true;
  }
  function overlay(pieceId: string, unit: number) {
    if (!active) return null;
    return guides.map((g, i) => {
      if (g.pieceId !== pieceId) return null;
      const path = pathOf(g.path, false);
      if (!path) return null;
      const current = chosen === i;
      const inner = settings.innerLayer;
      const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
      const paired =
        line &&
        piece &&
        pieceId === inner?.pieceId &&
        sameGuide(
          inner.points.map((p) => fromPieceFraction(piece, p)),
          g.path,
        );
      // Keep the centre clear for grain arrows and pattern labels. Sample
      // along the actual curve even when the DXF vertices are uneven.
      const along = path.total / 4;
      const at = pointAt(path, along);
      const a = pointAt(path, along - unit),
        b = pointAt(path, along + unit);
      const reverse = paired && guideTranslation(line.path, g.path)?.reversed;
      const side = reverse ? -settings.side : settings.side;
      const angle = (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI - 90 * side;
      return (
        <g
          key={i}
          role='button'
          data-turn-piece={pieceId}
          aria-label={'line ' + (i + 1)}
          aria-pressed={Boolean(current || paired)}
          tabIndex={0}
          className='cursor-pointer'
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              select(i);
            }
          }}
        >
          <polyline
            points={ptsAttr(g.path)}
            fill='none'
            stroke={current ? 'var(--color-textColor)' : 'var(--color-highlightColor)'}
            strokeWidth={current || paired ? 3 : 2}
            strokeDasharray={current || paired || g.saved || owner.has(i) ? undefined : '5 3'}
            vectorEffect='non-scaling-stroke'
          />
          <polyline
            points={ptsAttr(g.path)}
            fill='none'
            stroke='transparent'
            strokeWidth={12}
            vectorEffect='non-scaling-stroke'
            pointerEvents='stroke'
          />
          {(current || paired) && (
            <path
              d='M0 0H19M13 -5L19 0L13 5'
              transform={`translate(${at.x} ${-at.y}) rotate(${angle}) scale(${unit})`}
              stroke={current ? 'var(--color-textColor)' : 'var(--color-highlightColor)'}
              strokeWidth={2}
              fill='none'
              pointerEvents='none'
            />
          )}
        </g>
      );
    });
  }
  const controls = active ? (
    <section
      aria-label='pre-fold'
      className='pointer-events-auto grid max-w-full gap-2 border border-borderColor bg-bgColor p-2 text-micro [&_button]:min-h-7 [@media(pointer:coarse)]:max-h-[50dvh] [@media(pointer:coarse)]:overflow-y-auto [@media(pointer:coarse)]:[&_:is(button,input,select)]:min-h-11 [&_button]:normal-case!'
    >
      <div className='flex flex-wrap items-center gap-1'>
        <span className='mr-auto font-bold'>pre-fold</span>
        {sequence.map((m, i) => (
          <Button
            type='button'
            key={m.id}
            size='xs'
            variant={line?.saved === m ? 'main' : 'secondary'}
            onClick={() =>
              select(
                guides.findIndex((g) => g.saved === m),
                true,
              )
            }
          >
            {i + 1}
          </Button>
        ))}
        <Button type='button' size='xs' variant='underline' onClick={close}>
          close
        </Button>
      </div>
      {!line ? (
        <span>
          {error || (guides.length ? 'Select an internal line' : 'Draw an internal line in Pattern to add a pre-fold.')}
        </span>
      ) : (
        <>
          <div className='flex flex-wrap gap-1'>
            <Button
              type='button'
              size='xs'
              variant={joining || settings.innerLayer ? 'main' : 'secondary'}
              onClick={() => {
                setError('');
                if (settings.innerLayer) {
                  setSettings({ ...settings, innerLayer: undefined });
                  return;
                }
                setJoining(!joining);
              }}
            >
              {settings.innerLayer ? 'unlink layer' : joining ? 'pick inner' : 'add layer'}
            </Button>
            {([1, -1] as const).map((side) => (
              <Button
                key={side}
                type='button'
                size='xs'
                aria-pressed={settings.side === side}
                variant={settings.side === side ? 'main' : 'secondary'}
                onClick={() => setSettings({ ...settings, side })}
              >
                {side === 1 ? 'left' : 'right'}
              </Button>
            ))}
            {(['inside', 'outside'] as const).map((toward) => (
              <Button
                key={toward}
                type='button'
                size='xs'
                aria-pressed={settings.toward === toward}
                variant={settings.toward === toward ? 'main' : 'secondary'}
                onClick={() => setSettings({ ...settings, toward })}
              >
                {toward}
              </Button>
            ))}
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            {(['angle', 'pressWeight'] as const).map((field) => (
              <label key={field} className='flex items-center gap-1'>
                {field === 'angle' ? 'angle °' : 'strength'}
                <Input
                  type='number'
                  step='any'
                  min={0}
                  max={field === 'angle' ? 360 : 100}
                  className='min-h-7 w-16 px-1 text-micro'
                  value={Number.isNaN(settings[field]) ? '' : settings[field] ?? 1}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setSettings({ ...settings, [field]: e.target.valueAsNumber })
                  }
                />
              </label>
            ))}
          </div>
          <div className='flex gap-2'>
            <Button
              type='button'
              size='xs'
              variant='main'
              disabled={joining}
              onClick={() => save()}
            >
              {line.saved ? 'update' : 'apply'}
            </Button>
            {line.saved && (
              <Button type='button' size='xs' variant='underline' onClick={() => save(true)}>
                remove
              </Button>
            )}
            {error && <span role='alert'>{error}</span>}
          </div>
        </>
      )}
    </section>
  ) : null;
  return { active, begin: () => setActive(true), close, controls, pick, overlay };
}

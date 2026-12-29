import { v4 as uuidv4 } from 'uuid';
import { useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, CheckboxCommon, Input } from 'ui';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { fromPieceFraction, toPieceFraction, type PatternMark } from './pattern-marks';
import { corners, ironSchema, mapIron, regionsOverlap, type Iron, type IronRegion } from './iron';

export function IronIcon() {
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
      <path d='M1 13Q3 7 11 7h4l1.5 6zM6 4h7q2 0 2 3M1 16h16' />
    </svg>
  );
}

type Layer = 'upper' | 'lower';
type Selection = Partial<Iron>;
type Corner = { pieceId: string; at: ShirtPoint };
export function useIron(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  write: (marks: readonly PatternMark[]) => void,
) {
  const [active, setActive] = useState(false);
  const [selected, select] = useState<string>();
  const [draft, setDraft] = useState<{ source?: PatternMark; values: Selection }>();
  const [target, setTarget] = useState<Layer>('upper');
  const [corner, setCorner] = useState<Corner>();
  const [kind, setKind] = useState<IronRegion['kind']>('area');
  const [width, setWidth] = useState('');
  const [error, setError] = useState('');
  const sequence = marks.filter((m) => m.iron);
  const saved = sequence.find((m) => m.id === selected);
  const piece = (id: string) => fixture.pieces.find((p) => p.pieceId === id);
  const resolved = (value: Iron) => mapIron(value, (id, p) => fromPieceFraction(piece(id)!, p));
  const values: Selection =
    draft && draft.source === saved ? draft.values : saved?.iron ? resolved(saved.iron) : {};
  const side = values.side ?? 1;
  const change = (next: Selection) => {
    setDraft({ source: saved, values: next });
    setError('');
  };
  function reset(mark?: PatternMark) {
    select(mark?.id);
    setDraft(undefined);
    setError('');
    setCorner(undefined);
    setTarget('upper');
    setKind(mark?.iron?.upper.kind ?? 'area');
    setWidth(String(mark?.iron?.upper.widthMm ?? ''));
  }
  function close() {
    reset();
    setActive(false);
  }
  function choose(layer: Layer) {
    setCorner(undefined);
    setTarget(layer);
    setError('');
    const current = values[layer];
    if (current) {
      setKind(current.kind);
      setWidth(String(current.widthMm ?? ''));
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
    const transform = group?.getScreenCTM();
    const id =
      event.target.closest('[data-iron-piece]')?.getAttribute('data-iron-piece') ??
      group?.getAttribute('data-cad-zero-connect-piece');
    if (!id || !transform || !piece(id)) return false;
    event.preventDefault();
    event.stopPropagation();
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    const at = { x: p.x, y: -p.y };
    if (!corner || corner.pieceId !== id) {
      setCorner({ pieceId: id, at });
      setError('');
      return true;
    }
    const a = corner.at;
    if (kind === 'area' ? a.x === at.x || a.y === at.y : a.x === at.x && a.y === at.y) {
      setError('pick another point');
      return true;
    }
    if (kind === 'line' && !(Number(width) > 0)) {
      setError('enter width');
      return true;
    }
    const region: IronRegion =
      kind === 'area'
        ? { pieceId: id, kind, points: corners(a, at) }
        : { pieceId: id, kind, points: [a, at], widthMm: Number(width) };
    const other = target === 'upper' ? 'lower' : 'upper';
    if (values[other] && regionsOverlap(region, values[other])) {
      setError('separate areas');
      setCorner(undefined);
      return true;
    }
    change({ ...values, [target]: region });
    setCorner(undefined);
    if (!values[other]) setTarget(other);
    return true;
  }
  function save() {
    const parsed = ironSchema.safeParse({ ...values, side });
    if (!parsed.success) {
      setError('check areas');
      return;
    }
    if (regionsOverlap(parsed.data.upper, parsed.data.lower)) {
      setError('separate areas');
      return;
    }
    const iron = mapIron(parsed.data, (id, p) => toPieceFraction(piece(id)!, p));
    const mark: PatternMark = {
      id: saved?.id ?? uuidv4(),
      pieceId: iron.upper.pieceId,
      mode: 'line',
      points: [],
      guideline: true,
      iron,
    };
    write(saved ? marks.map((m) => (m === saved ? mark : m)) : [...marks, mark]);
    reset(mark);
  }
  function overlay(id: string, unit: number) {
    const panel = piece(id);
    if (!active || !panel) return null;
    const rings = sequence.filter((m) => m !== saved).map((m) => resolved(m.iron!));
    const color = (key: Layer) =>
      key === 'upper' ? 'var(--color-highlightColor)' : 'var(--color-textColor)';
    return (
      <g data-iron-piece={id}>
        <polygon
          points={ptsAttr(panel.contours[0].vertices.map((v) => v.pointMm))}
          fill='transparent'
          pointerEvents='fill'
          className='cursor-crosshair'
        />
        {[...rings, values].map((pair, i) =>
          (['upper', 'lower'] as const).map((key) => {
            const r = pair[key];
            if (r?.pieceId !== id) return null;
            const stroke = color(key);
            return (
              <g key={i + key} pointerEvents='none' opacity={pair === values ? 1 : 0.45}>
                {r.kind === 'area' ? (
                  <polygon
                    points={ptsAttr(r.points)}
                    stroke={stroke}
                    fill={stroke}
                    fillOpacity={0.2}
                    strokeDasharray={key === 'lower' ? '4 3' : undefined}
                    strokeWidth={2}
                    vectorEffect='non-scaling-stroke'
                  />
                ) : (
                  <>
                    <polyline
                      points={ptsAttr(r.points)}
                      fill='none'
                      stroke={stroke}
                      strokeWidth={r.widthMm}
                      strokeLinecap='round'
                      opacity={0.3}
                    />
                    <polyline
                      points={ptsAttr(r.points)}
                      fill='none'
                      stroke={stroke}
                      strokeWidth={2}
                      vectorEffect='non-scaling-stroke'
                    />
                  </>
                )}
              </g>
            );
          }),
        )}
        {corner?.pieceId === id && (
          <circle
            pointerEvents='none'
            cx={corner.at.x}
            cy={-corner.at.y}
            r={4 * unit}
            fill={color(target)}
          />
        )}
      </g>
    );
  }
  const ready = !!values.upper && !!values.lower && !corner;
  const controls = active ? (
    <section
      aria-label='iron'
      className='pointer-events-auto grid max-w-full gap-2 border border-borderColor bg-bgColor p-2 text-micro [&_button]:min-h-7 [&_button]:normal-case!'
    >
      <div className='flex flex-wrap items-center gap-1'>
        <span className='mr-auto font-bold'>iron</span>
        {sequence.map((m, i) => (
          <Button
            key={m.id}
            type='button'
            size='xs'
            variant={saved === m ? 'main' : 'secondary'}
            onClick={() => reset(m)}
          >
            {i + 1}
          </Button>
        ))}
        <Button type='button' size='xs' variant='underline' onClick={() => reset()}>
          new
        </Button>
        <Button type='button' size='xs' variant='underline' onClick={close}>
          close
        </Button>
      </div>
      <div className='flex flex-wrap gap-1'>
        {(['upper', 'lower'] as const).map((key) => (
          <Button
            key={key}
            type='button'
            size='xs'
            variant={target === key ? 'main' : 'secondary'}
            aria-label={key}
            aria-pressed={target === key}
            onClick={() => choose(key)}
          >
            {key}
            {values[key] ? ' ✓' : ''}
          </Button>
        ))}
        {(['area', 'line'] as const).map((k) => (
          <Button
            key={k}
            type='button'
            size='xs'
            variant={kind === k ? 'main' : 'secondary'}
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setCorner(undefined);
              setError('');
            }}
          >
            {k}
          </Button>
        ))}
      </div>
      {kind === 'line' && (
        <label>
          width mm{' '}
          <Input
            aria-label='width mm'
            type='number'
            step='any'
            min={0}
            value={width}
            className='w-16 p-1 text-micro'
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const text = e.currentTarget.value;
              setWidth(text);
              const current = values[target];
              if (current?.kind === 'line')
                change({ ...values, [target]: { ...current, widthMm: Number(text) } });
            }}
          />
        </label>
      )}
      <div className='flex flex-wrap gap-1'>
        {([1, -1] as const).map((s) => (
          <Button
            key={s}
            size='xs'
            type='button'
            variant={side === s ? 'main' : 'secondary'}
            aria-pressed={side === s}
            onClick={() => change({ ...values, side: s })}
          >
            {s === 1 ? 'outside' : 'inside'}
          </Button>
        ))}
        <Button
          type='button'
          size='xs'
          variant='secondary'
          disabled={!ready}
          onClick={() => {
            change({ ...values, upper: values.lower, lower: values.upper });
            choose(target === 'upper' ? 'lower' : 'upper');
          }}
        >
          swap
        </Button>
      </div>
      <label className='flex items-center gap-1'>
        <CheckboxCommon
          name='iron-before-play'
          checked={!!values.beforePlay}
          onChange={(checked) => change({ ...values, beforePlay: checked || undefined })}
        />
        before play
      </label>
      {error || !ready ? (
        <span role='status'>
          {error ||
            (kind === 'area'
              ? corner
                ? 'opposite corner'
                : 'pick corner'
              : corner
                ? 'pick end'
                : 'pick start')}
        </span>
      ) : null}
      <div className='flex gap-1'>
        <Button type='button' size='xs' variant='main' disabled={!ready} onClick={save}>
          {saved ? 'update' : 'apply'}
        </Button>
        {saved && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            onClick={() => {
              write(marks.filter((m) => m !== saved));
              reset();
            }}
          >
            remove
          </Button>
        )}
      </div>
    </section>
  ) : null;
  return {
    active,
    close,
    begin() {
      reset();
      setActive(true);
    },
    pick,
    overlay,
    controls,
  };
}

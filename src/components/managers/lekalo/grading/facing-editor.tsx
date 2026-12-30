import { useState, useMemo } from 'react';
import { Button, Select, Input, ViewSwitch } from 'ui';
import {
  automaticEdge,
  boundFacingEdge,
  interval,
  facingEdges,
  facingSource,
  previewFacing,
  sourceRing,
} from './derived-facing';
import type { FacingParams, FacingRecipe } from './facing-params';
import type { PieceGrading, GradeEditPreview } from './operations';
import type { ShirtPoint } from '../fixture';
import { strip } from './panels';
import { gradeNumber } from './rules';
import { line } from './artwork';
import { PiecePreview, preparePreview } from './piece-preview';

export function GradeInterval({
  model,
  size,
  points,
}: {
  model: PieceGrading;
  size: string;
  points: readonly ShirtPoint[];
}) {
  const ring = model.rings.get(size)?.outline;
  if (!ring?.length) return null;
  const id = model.sheet.pieceId;
  const drawing = preparePreview(id, ring, model.fixture.gradeArtwork?.get(id)?.get(size));
  const xs = ring.map((p) => p.x),
    ys = ring.map((p) => -p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const pad = Math.max(w, h) / 12;
  return (
    <svg
      className='h-24 w-28'
      role='img'
      aria-label='Source edge with start point'
      viewBox={[x - pad, y - pad, w + pad * 2, h + pad * 2].join(' ')}
    >
      <PiecePreview drawing={drawing} />
      <polyline
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={3}
        points={line(points)}
        vectorEffect='non-scaling-stroke'
      />
      <circle
        cx={points[0].x}
        cy={-points[0].y}
        r={pad * 0.55}
        fill='var(--color-highlightColor)'
      />
    </svg>
  );
}
const labels = {
  widthMm: 'WIDTH',
  allowanceMm: 'ALLOWANCE',
  trimStartMm: 'START',
  trimEndMm: 'END',
};
type Field = keyof typeof labels;
export function FacingEditor({
  model,
  recipe,
  size,
  enabled,
  onBack,
  onPair,
  onPreview,
}: {
  model: PieceGrading;
  recipe: FacingRecipe;
  size: string;
  enabled: boolean;
  onBack: () => void;
  onPair: (id: string) => void;
  onPreview: (preview: GradeEditPreview) => void;
}) {
  const { fixture, sheet } = model;
  const [error, setError] = useState('');
  const data = useMemo(() => {
    try {
      return { parent: facingSource(model).parent };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [model]);
  const { parent } = data;
  const base = sheet.projectSize ?? sheet.base;
  const available = parent?.sheet.sizes.filter((s) => s !== base && parent.rings.has(s)) ?? [];
  const choices = [
    ...new Set([...available, ...sheet.rows.filter((r) => r.facing).map((r) => r.size)]),
  ];
  const [target, setTarget] = useState(
    size !== base && choices.includes(size) ? size : choices[0] ?? '',
  );
  const current = sheet.rows.find((r) => r.size === target)?.facing;
  const [manual, setManual] = useState('');
  const [swapped, setSwapped] = useState(false);
  const [from, setFrom] = useState('');
  const [all, setAll] = useState(false);
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  const [side, setSide] = useState<FacingParams['side']>();
  const sourceSize = from || (current?.sourceSize ?? target);
  const role = recipe.reference.role;
  const mapping = useMemo(() => {
    if (!parent || !sourceSize) return;
    try {
      const ring = sourceRing(parent, role, sourceSize);
      const edges = facingEdges(ring);
      const auto = boundFacingEdge(parent, recipe, sourceSize, ring, current);
      const original = manual ? edges[Number(manual)]?.edge : auto;
      const edge =
        original && swapped
          ? { start: original.end, end: original.start, reverse: !original.reverse }
          : original;
      const points = edge ? interval(ring, edge).points : undefined;
      return { ring, edges, auto, edge, points };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [parent, recipe, sourceSize, role, manual, current, swapped]);
  const defaults = current ?? recipe;
  const ready =
    enabled &&
    target &&
    current?.state !== 'detached' &&
    !sheet.locked.includes(target) &&
    target !== sheet.base;
  const batch = available.filter(
    (s) => !model.rings.has(s) && parent && automaticEdge(parent, recipe, s),
  );
  const unassigned = available.filter((s) => !model.rings.has(s) && !batch.includes(s));
  const submit = (action: 'link' | 'freeze' | 'resume' | 'unlink') => {
    try {
      const settings = { ...defaults };
      for (const k of Object.keys(labels) as Field[]) {
        const value = gradeNumber(values[k] ?? String(defaults[k]));
        if (value === undefined && action === 'link')
          throw new Error('Review ' + labels[k] + ' in mm.');
        settings[k] = value ?? defaults[k];
      }
      settings.side = side ?? defaults.side;
      if (
        action === 'link' &&
        (!settings.widthMm ||
          settings.widthMm < 1 ||
          settings.widthMm > 200 ||
          settings.allowanceMm < 0 ||
          settings.allowanceMm > 50 ||
          settings.trimStartMm < 0 ||
          settings.trimEndMm < 0)
      )
        throw new Error('Width 1–200 mm · allowance 0–50 mm · trims ≥ 0 mm.');
      const picks =
        action === 'link' && all
          ? batch.map((s) => ({ size: s, sourceSize: s, params: settings }))
          : [
              {
                size: target,
                sourceSize,
                edge: manual || swapped ? mapping?.edge : undefined,
                params: action === 'link' ? settings : undefined,
              },
            ];
      onPreview(previewFacing(model, action, picks));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div onChange={() => setError('')}>
      <div className={strip}>
        <Button size='xs' type='button' variant='underline' onClick={onBack}>
          ‹ LAYERS
        </Button>
        <span>
          FACING · {fixture.pieceDisplayNames.get(recipe.pieceId) ?? recipe.pieceId} /{' '}
          {role === 'cut-boundary' ? 'CUT' : 'SEWING'}
        </span>
        {parent && (
          <Button
            size='xs'
            type='button'
            variant='secondary'
            onClick={() => onPair(recipe.pieceId)}
          >
            ISOLATE PAIR
          </Button>
        )}
        {choices.length > 0 && (
          <Select
            native
            aria-label='Facing size'
            className='w-auto max-w-36'
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setManual('');
              setAll(false);
              setFrom('');
              setSwapped(false);
              setValues({});
              setSide(undefined);
            }}
          >
            {choices.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        {target && available.length > 1 && current?.state !== 'detached' && (
          <label className='flex items-center gap-1'>
            FROM
            <Select
              native
              className='w-auto max-w-36'
              aria-label='Facing source size'
              disabled={all}
              value={sourceSize}
              onChange={(e) => {
                setFrom(e.target.value);
                setManual('');
                setSwapped(false);
              }}
            >
              {[...new Set([sourceSize, ...available])].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </label>
        )}
        {current && (
          <span>
            {current.state.toUpperCase()} · {current.length.toFixed(2)} mm
          </span>
        )}
      </div>
      {target && (
        <div className='flex items-center px-2 gap-2'>
          {parent && mapping?.ring && mapping.points && (
            <GradeInterval model={parent} size={sourceSize} points={mapping.points} />
          )}
          <div className='min-w-0 flex-1'>
            <div className={strip}>
              {mapping?.edges && (
                <Select
                  native
                  className='w-auto max-w-36'
                  aria-label='Facing source edge'
                  disabled={all}
                  value={manual}
                  onChange={(e) => {
                    setManual(e.target.value);
                    setSwapped(false);
                  }}
                >
                  <option value='' disabled={!mapping.auto}>
                    {mapping.auto ? 'BOUND EDGE' : 'CHOOSE EDGE'}
                  </option>
                  {mapping.edges.map((e, i) => (
                    <option key={i} value={i}>
                      {i + 1} · {e.length.toFixed(2)} mm
                    </option>
                  ))}
                </Select>
              )}
              {mapping?.edge && (
                <Button
                  type='button'
                  size='xs'
                  variant={swapped ? 'main' : 'secondary'}
                  aria-pressed={swapped}
                  disabled={all}
                  onClick={() => setSwapped(!swapped)}
                >
                  REVERSE
                </Button>
              )}
              <ViewSwitch<FacingParams['side']>
                label='Facing side'
                options={[
                  { value: 'inside', label: 'INSIDE' },
                  { value: 'outside', label: 'OUTSIDE' },
                ]}
                value={side ?? defaults.side}
                onChange={setSide}
              />
            </div>
            <div className={strip}>
              {(Object.keys(labels) as Field[]).map((k) => (
                <label key={k} className='flex items-center gap-1'>
                  {labels[k]}
                  <Input
                    className='w-16'
                    inputMode='decimal'
                    aria-label={'Facing ' + labels[k].toLowerCase() + ' (mm)'}
                    value={values[k] ?? String(defaults[k])}
                    onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                  />
                </label>
              ))}{' '}
              mm
            </div>
          </div>
        </div>
      )}
      <div className={strip}>
        {current && current.state !== 'detached' && (
          <>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              disabled={!ready || (current.state === 'frozen' && !mapping?.edge)}
              onClick={() => submit(current.state === 'follow' ? 'freeze' : 'resume')}
            >
              {current.state === 'follow' ? 'FREEZE' : 'RESUME'}
            </Button>
            <Button
              type='button'
              size='xs'
              variant='underline'
              disabled={!ready}
              onClick={() => submit('unlink')}
            >
              UNLINK
            </Button>
          </>
        )}
        {batch.length > 0 && !current && !manual && !swapped && sourceSize === target && (
          <Button
            type='button'
            size='xs'
            variant={all ? 'main' : 'secondary'}
            aria-pressed={all}
            onClick={() => setAll(!all)}
          >
            ALL BOUND · {batch.length}
          </Button>
        )}
        {target && (
          <Button
            type='button'
            size='xs'
            disabled={!ready || !!data.error || (!all && !mapping?.edge)}
            onClick={() => submit('link')}
          >
            PREVIEW FACING
          </Button>
        )}
        {all && (
          <span>
            {batch.join(', ')}
            {unassigned.length ? ' · Review ' + unassigned.join(', ') : ''}
          </span>
        )}
        {!target && <span>Grade the source piece first.</span>}
      </div>
      {(error || data.error || mapping?.error) && (
        <div className='px-2 text-error' role='alert'>
          {error || data.error || mapping?.error}
        </div>
      )}
    </div>
  );
}

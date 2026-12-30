import { useContext } from 'react';
import { Button, ViewSwitch } from 'ui';
import { GradeDisplayContext } from './drawing';
import {
  layerNames,
  layerPresets,
  cycleLayer,
  hasArtwork,
  type Layers,
  type Isolation,
} from './layers';
import { GradeIcon } from './symbols';
import { strip } from './panels';

export function LayerMenu({
  pair,
  isolation,
  onIsolate,
  grid,
  onGrid,
  onChange,
  onPreset,
  onPieces,
  onFusing,
  onAllowance,
  restore,
}: {
  pair?: string;
  isolation: Isolation;
  onIsolate: (i: Isolation) => void;
  grid: boolean;
  onGrid: (v: boolean) => void;
  onChange: (v: Layers) => void;
  onPreset: (v: Layers) => void;
  onPieces: () => void;
  onFusing: () => void;
  onAllowance: () => void;
  restore?: () => void;
}) {
  const { layers, visible, active, artwork, graphics, previous, scene, canShowFusing, fusing } =
    useContext(GradeDisplayContext)!;
  return (
    <>
      <div className={strip + ' grade-presets'}>
        {' '}
        {Object.entries(layerPresets).map(([name, value]) => (
          <Button
            key={name}
            type='button'
            size='xs'
            variant='secondary'
            onClick={() => onPreset(value)}
          >
            {name.toUpperCase()}
          </Button>
        ))}
      </div>
      <div className='grade-legend flex items-center gap-2 px-3 py-2 text-labelColor'>
        <GradeIcon name='eye' /> ON <GradeIcon name='ghost' /> FADED <GradeIcon name='hide' /> OFF
      </div>
      <div className='grade-layer-list grid gap-1 px-2 pb-1'>
        {layerNames.map((key) => {
          const available = visible.filter(
            (s) =>
              scene.rows.get(s)?.frame &&
              (key === 'previous'
                ? previous?.has(s)
                : key === 'fusing'
                  ? canShowFusing
                  : key === 'graphics'
                    ? graphics?.has(s)
                    : hasArtwork(key, artwork.get(s))),
          );
          const mode = layers[key];
          const label = {
            cut: 'Cut line',
            sewing: 'Sewing line',
            internal: 'Internal lines',
            notches: 'Notches',
            drills: 'Drills',
            fasteners: 'Fasteners',
            graphics: 'Graphics',
            fusing: 'Fusing',
            grain: 'Grainline',
            text: 'Text',
            points: 'Grade points',
            vectors: 'Vectors',
            lengths: 'Lengths',
            original: 'Original',
            previous: 'Previous',
          }[key];
          const missing = visible.filter((s) => !available.includes(s));
          return (
            <Button
              key={key}
              type='button'
              size='xs'
              variant='secondary'
              aria-label={key.toUpperCase()}
              aria-pressed={mode === 'background' ? 'mixed' : mode === 'pick'}
              disabled={!available.length}
              data-layer-mode={mode}
              title={
                (missing.length ? 'No data for ' + missing.join(', ') + '. ' : '') +
                'Cycle pick, background and hidden'
              }
              onClick={() => onChange({ ...layers, [key]: cycleLayer(mode) })}
            >
              <GradeIcon
                name={
                  !available.length || mode === 'off'
                    ? 'hide'
                    : mode === 'background'
                      ? 'ghost'
                      : 'eye'
                }
              />
              {label}
              {available.length > 0 && !available.includes(active) ? ' *' : ''}
            </Button>
          );
        })}
      </div>
      <div className={strip}>
        <Button type='button' size='xs' variant='secondary' onClick={onPieces}>
          PIECES
        </Button>
        {!scene.facing && !scene.sheet.constant && scene.rows.size > 1 && (
          <Button type='button' size='xs' variant='secondary' onClick={onAllowance}>
            ALLOWANCE
          </Button>
        )}
        <Button type='button' size='xs' variant='underline' disabled={!restore} onClick={restore}>
          RESTORE
        </Button>
        <ViewSwitch<Isolation>
          label='Isolate pieces'
          value={isolation}
          onChange={onIsolate}
          options={[
            { value: 'all', label: 'ALL' },
            { value: 'piece', label: 'PIECE' },
            ...(pair ? [{ value: 'pair' as const, label: 'PAIR' }] : []),
          ]}
        />
        {!pair && <span className='text-labelColor'>No linked pair</span>}
        <Button
          type='button'
          size='xs'
          aria-pressed={grid}
          variant={grid ? 'main' : 'secondary'}
          onClick={() => onGrid(!grid)}
        >
          GRID
        </Button>
      </div>
      {fusing && (
        <div className='px-2 pb-1 text-labelColor' data-grade-fusing-summary>
          <Button type='button' variant='secondary' size='xs' onClick={onFusing}>
            FUSING RULES
          </Button>{' '}
          {fusing.article} · {fusing.quantity} pcs ·{' '}
          {visible
            .map(
              (s) =>
                s +
                (fusing.rules.has(s) ? ' LOCAL' : '') +
                ' ' +
                (fusing.rows.has(s)
                  ? (fusing.rows.get(s)!.areaMm2 / 100).toFixed(2) + ' cm²'
                  : 'REVIEW'),
            )
            .join(' · ')}
        </div>
      )}
      {visible.length > 1 && (
        <div className='px-2 pb-1 text-labelColor'>* Other sizes only · no data for {active}</div>
      )}
    </>
  );
}

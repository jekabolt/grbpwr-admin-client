import { Button, Input, Select, ViewSwitch } from 'ui';
import { directions, type DirectionSettings } from './direction';
import type { PieceGrading } from './operations';
import type { ShirtPoint } from '../fixture';
import type { GradeScope } from './rules';
import { strip } from './panels';
import { useDistanceTap } from './distance-input';
import { gradeNumber } from './rules';
import type { RulerOrigin } from './front-ruler';
import type { InternalRuler, LinePick } from './internal-ruler';

export type DirectionEntry = DirectionSettings & {
  model: PieceGrading;
  text: string;
  locate?: boolean;
  origin?: string;
  internal?: LinePick;
  linkedPoint?: { id: string; reference?: string };
  movingNotch?: import('./measured-notch').MeasuredSelection;
  returnRuler?: DirectionEntry;
  stitching?: boolean;
  notch?: { stroke: readonly [ShirtPoint, ShirtPoint]; apply: () => void };
  live?: boolean;
  pad?: string;
};

// The geometry keeps signed distances. In Adjust the user chooses the side
// independently, even before typing or replacing the first digit.
export function offsetInput(entry: DirectionEntry, value: string, change: (s: string) => void) {
  if (!entry.live || entry.locate || (entry.kind !== 'normal' && entry.kind !== 'parallel'))
    return { value, change };
  const inward = /^[-−]/.test(value);
  const magnitude = value.replace(/^[+−-]/, '');
  return {
    value: magnitude,
    change: (s: string) => change(inward && !/^[+−-]/.test(s) ? '-' + s : s),
    control: (
      <ViewSwitch
        label='Offset direction'
        value={inward ? 'in' : 'out'}
        options={[
          { value: 'out', label: 'OUT' },
          { value: 'in', label: 'IN' },
        ]}
        onChange={(v) => change(v === 'in' ? '-' + magnitude : magnitude)}
      />
    ),
  };
}

const captions = {
  down: 'DOWN',
  up: 'UP',
  left: 'LEFT',
  right: 'RIGHT',
  parallel: 'MOVE EDGE',
  normal: 'NORMAL',
  tangent: 'TANGENT',
  grain: 'GRAIN',
  axis: 'AXIS',
  extend: 'EXTEND',
  rotate: 'ROTATE',
};

export function AdjustMenu({
  movable,
  matched,
  internal,
  quick,
  onChoose,
}: {
  movable: boolean;
  matched: boolean;
  internal: boolean;
  quick: boolean;
  onChoose: (choice: string) => void;
}) {
  return (
    <Select
      native
      className='w-auto max-w-36'
      aria-label='Adjust pattern'
      value=''
      onChange={(e) => onChoose(e.target.value)}
    >
      <option value='' disabled>
        {quick ? 'QUICK X/Y' : 'ADJUST'}
      </option>
      {movable && <option value='down'>MOVE POINT</option>}
      {movable && <option value='parallel'>MOVE EDGE</option>}
      {movable && <option value='length'>CHANGE LENGTH</option>}
      {(matched || internal) && (
        <option value='along'>{internal ? 'POINT ON LINE' : 'POINT ALONG CUT'}</option>
      )}
      {movable && <option value='curve'>RANGE A/B</option>}
      <option value='quick'>{quick ? 'HIDE X/Y' : 'QUICK X/Y'}</option>
    </Select>
  );
}

export function ReferenceEditor({
  review,
  lines,
  size,
  issue,
  onChoose,
  onClose,
  onApply,
}: {
  review?: ReturnType<typeof import('./internal-landmark').landmarkReview>;
  lines: ReturnType<typeof import('./internal-landmark').landmarkLines>;
  size: string;
  issue?: string;
  onChoose?: (key: string) => void;
  onClose: () => void;
  onApply?: () => void;
}) {
  return (
    <div
      data-grade-point-reference=''
      className='grade-reach flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-2 py-1'
    >
      <label className='flex min-w-0 items-center gap-2'>
        <strong className='shrink-0'>Reference line</strong>
        <Select
          native
          disabled={!onChoose}
          className='min-w-0 w-auto max-w-60'
          aria-label='Reference line'
          value={review?.key ?? ''}
          onChange={(e) => onChoose?.(e.target.value)}
        >
          {!review && (
            <option value='' disabled>
              Choose line
            </option>
          )}
          {lines.map(({ line, key }) => (
            <option key={line.index} value={key}>
              {line.name}
            </option>
          ))}
        </Select>
      </label>
      <div aria-live='polite' className='flex flex-col gap-1'>
        {issue ? (
          <span role='alert' className='text-error'>
            {issue}
          </span>
        ) : (
          review && (
            <>
              <span>
                <strong>{Number(review.distance.toFixed(2))} mm</strong> {review.origin}
                {review.offsetMm >= 0.005 && (
                  <>
                    {' '}
                    · <strong>{Number(review.offsetMm.toFixed(2))} mm</strong> {review.offset}
                  </>
                )}
              </span>
              {review.update && <span className='text-labelColor'>Point stays in place</span>}
            </>
          )
        )}
      </div>
      <div className='ml-auto flex items-center gap-1'>
        <Button type='button' size='xs' variant='secondary' onClick={onClose}>
          {review?.update || issue ? 'CANCEL' : 'CLOSE'}
        </Button>
        {review?.update && onApply && (
          <Button type='button' size='xs' variant='main' onClick={onApply}>
            RELINK · {size}
          </Button>
        )}
      </div>
    </div>
  );
}

export function DirectionEditor({
  entry,
  onContour,
  onPosition,
  onNotch,
  onEditNotch,
  inspectNotch,
  notchIssue,
  origins,
  lines,
  source,
  selected,
  size,
  scope,
  points,
  neighbors,
  location,
  ready,
  review,
  onEdit,
  onPreview,
  onCancel,
}: {
  entry: DirectionEntry;
  origins?: RulerOrigin[];
  lines: InternalRuler[];
  source?: string;
  selected: string;
  size: string;
  scope: GradeScope;
  points: string[];
  neighbors?: { before: { id: string }; after: { id: string } };
  location?: { action?: string; note?: string; match?: { at: ShirtPoint } };
  ready?: boolean;
  review?: boolean;
  onEdit: (e: DirectionEntry) => void;
  onContour?: () => void;
  onPosition?: () => void;
  onNotch?: () => void;
  onEditNotch?: () => void;
  inspectNotch?: boolean;
  notchIssue?: string;
  onPreview: () => void;
  onCancel: () => void;
}) {
  const { kind, text, from, to, locate } = entry;
  const origin = origins?.find((o) => o.id === entry.origin);
  const inside = lines.find((l) => l.index === entry.internal?.index);
  const touch = useDistanceTap();
  const input = offsetInput(entry, text, (next) => onEdit({ ...entry, text: next }));
  const side = locate || kind === 'tangent' || kind === 'normal' || kind === 'parallel';
  const reference = kind === 'rotate' || kind === 'extend';
  const unit = kind === 'rotate' ? '°' : 'mm';
  if (entry.movingNotch) {
    if (inspectNotch)
      return (
        <div
          className='grade-reach flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-2 py-1'
          data-grade-notch-inspect=''
        >
          <strong>{origin?.[entry.side].name} · Notch</strong>
          <span>
            {entry.movingNotch.mm} mm from {entry.movingNotch.start.toLowerCase()} ·{' '}
            {entry.stitching ? 'Stitching' : 'Cut'}
          </span>
          <Button
            type='button'
            className='ml-auto'
            size='xs'
            variant='secondary'
            onClick={onCancel}
          >
            DONE
          </Button>
        </div>
      );
    const invalid = notchIssue || (!location?.match && (location?.note || 'Enter a distance.'));
    const disabled =
      !onNotch ||
      !!invalid ||
      entry.pad !== undefined ||
      gradeNumber(text) === entry.movingNotch.mm;
    return (
      <form
        className='grade-reach flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-2 py-1'
        data-grade-notch-move=''
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) onNotch?.();
        }}
      >
        <div className='flex min-w-0 flex-wrap items-baseline gap-x-3'>
          <strong>{origin?.[entry.side].name} · Notch</strong>
          <span className='text-labelColor'>
            From {origin?.name.toLowerCase()} · {entry.stitching ? 'Stitching' : 'Cut'}
          </span>
        </div>
        <label className='flex items-center gap-1'>
          <Input
            className='w-20'
            aria-label='Notch distance'
            autoFocus
            {...touch(() => onEdit({ ...entry, pad: text }))}
            onFocus={(e) => e.target.select()}
            onChange={(e) => input.change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
            aria-invalid={!!invalid}
            value={input.value}
          />
          mm
        </label>
        {invalid && (
          <span role='status' className='max-w-full whitespace-normal text-error'>
            {invalid}
          </span>
        )}
        <div className='ml-auto flex items-center gap-1'>
          <Button type='button' size='xs' variant='secondary' onClick={onCancel}>
            CANCEL
          </Button>
          <Button type='submit' size='xs' variant='main' disabled={disabled}>
            MOVE NOTCH · {size}
          </Button>
        </div>
      </form>
    );
  }
  if (entry.notch && origin) {
    return (
      <div
        className='grade-reach flex min-w-0 flex-wrap items-center gap-2 px-2 py-1'
        data-grade-notch-review=''
      >
        <div className='mr-auto flex flex-wrap items-baseline gap-x-2'>
          <strong>{origin[entry.side].name}</strong>
          <span>
            {text} mm from {origin.name.toLowerCase()}
          </span>
          <span className='text-labelColor'>{entry.stitching ? 'Stitching' : 'Cut'}</span>
        </div>
        <div className='ml-auto flex items-center gap-1'>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            onClick={() => onEdit({ ...entry, notch: undefined })}
          >
            BACK
          </Button>
          <Button type='button' size='xs' variant='main' onClick={onNotch} disabled={!onNotch}>
            ADD NOTCH · {size}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      className={
        'flex items-center min-w-0 grade-reach' +
        (onNotch ? ' max-lg:flex-col max-lg:items-stretch max-lg:pb-1' : '')
      }
    >
      <div className={strip + ' flex-1 flex-wrap max-h-36 overflow-y-auto'}>
        {locate && (origins?.length || lines.length) ? (
          <Select
            native
            className={lines.length ? 'w-auto max-w-60' : 'w-auto max-w-48'}
            aria-label='Measure from'
            value={inside ? 'inside:' + inside.index : entry.origin ? 'corner:' + entry.origin : ''}
            onChange={(e) => {
              const next = origins?.find((o) => 'corner:' + o.id === e.target.value);
              const line = lines.find((l) => 'inside:' + l.index === e.target.value);
              onEdit({
                ...entry,
                origin: next?.id,
                internal: line && { index: line.index },
                side: line ? 'before' : next?.preferred ?? 'after',
                stitching: !!next && entry.stitching,
              });
            }}
          >
            {selected && <option value=''>From {selected}</option>}
            {origins?.map((o) => (
              <option key={o.id} value={'corner:' + o.id}>
                From {o.name.toLowerCase()}
              </option>
            ))}
            {!!lines.length && (
              <optgroup label='Internal lines'>
                {lines.map((l) => (
                  <option key={l.index} value={'inside:' + l.index}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        ) : (
          <span>
            {selected} · {size}
            {!locate && scope === 'outward' ? ' OUTWARD' : ''}
          </span>
        )}
        {locate ? (
          inside ? null : origin?.[entry.side].sewing || entry.stitching ? (
            <ViewSwitch
              label='Measure along'
              className='min-h-8'
              value={entry.stitching ? 'sewing' : 'cut'}
              options={[
                { value: 'cut', label: 'Cut' },
                { value: 'sewing', label: 'Stitching' },
              ]}
              onChange={(v) => onEdit({ ...entry, stitching: v === 'sewing' })}
            />
          ) : (
            <b>ALONG CUT</b>
          )
        ) : (
          <Select
            native
            className='w-auto max-w-36'
            aria-label='Direction tool'
            value={kind}
            onChange={(e) => {
              const next = e.target.value as DirectionSettings['kind'];
              onEdit({
                ...entry,
                kind: next,
                from: from === selected ? undefined : from,
                text: next === 'rotate' || kind === 'rotate' ? '' : text,
              });
            }}
          >
            {directions.map((k) => (
              <option key={k} value={k}>
                {captions[k]}
              </option>
            ))}
          </Select>
        )}
        {side && (
          <ViewSwitch
            label={inside ? 'Line direction' : 'Side at point'}
            className='min-h-8'
            value={entry.side}
            options={[
              {
                value: 'before',
                label:
                  inside?.sides[0] ??
                  origin?.before.name ??
                  (neighbors ? '→ ' + neighbors.before.id : 'BEFORE'),
              },
              {
                value: 'after',
                label:
                  inside?.sides[1] ??
                  origin?.after.name ??
                  (neighbors ? '→ ' + neighbors.after.id : 'AFTER'),
              },
            ]}
            onChange={(v) => onEdit({ ...entry, side: v })}
          />
        )}
        {(reference || kind === 'axis') && (
          <Select
            native
            className='w-auto max-w-28'
            aria-label='Reference point'
            value={from ?? ''}
            onChange={(e) =>
              onEdit({ ...entry, from: e.target.value, to: e.target.value === to ? undefined : to })
            }
          >
            <option value=''>{reference ? 'PIVOT' : 'START'}</option>
            {points
              .filter((id) => !reference || id !== selected)
              .map((id) => (
                <option key={id}>{id}</option>
              ))}
          </Select>
        )}
        {kind === 'axis' && (
          <Select
            native
            aria-label='Axis end'
            className='w-auto max-w-28'
            value={to ?? ''}
            onChange={(e) => onEdit({ ...entry, to: e.target.value })}
          >
            <option value=''>END</option>
            {points
              .filter((id) => id !== from)
              .map((id) => (
                <option key={id}>{id}</option>
              ))}
          </Select>
        )}
        {input.control}
        {!input.control && !locate && side && (
          <Button
            size='xs'
            type='button'
            variant='secondary'
            aria-label='Reverse direction amount'
            onClick={() =>
              onEdit({
                ...entry,
                text: text.startsWith('-') ? text.slice(1) : '-' + text.replace(/^[+−]/, ''),
              })
            }
          >
            ±
          </Button>
        )}
        <Input
          aria-label={
            locate
              ? inside
                ? 'Distance along internal line'
                : entry.stitching
                  ? 'Distance along stitching'
                  : 'Distance along cut'
              : 'Directed amount'
          }
          className='w-20'
          {...touch(() => onEdit({ ...entry, pad: text }))}
          autoFocus
          onFocus={(e) => e.target.select()}
          placeholder={unit}
          value={input.value}
          onChange={(e) => input.change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (locate ? location?.action : !entry.live || ready))
              onPreview();
            if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
        />
        <span>
          {unit}
          {inside && (!location?.note || location.note === 'Measure only')
            ? ' of ' + Number(inside.path.total.toFixed(2)) + ' mm'
            : locate
              ? location?.note &&
                !(onNotch && location.note === 'Measure only') &&
                ' · ' + location.note
              : !input.control && (side || reference || kind === 'axis' || kind === 'grain')
                ? ' · ' + source
                : ''}
        </span>
        {notchIssue && !onEditNotch && (
          <span className='max-w-full whitespace-normal text-labelColor' role='status'>
            {notchIssue}
          </span>
        )}
      </div>
      <div
        className={
          'ml-auto flex max-w-full flex-wrap items-center justify-end gap-1 pr-2' +
          (onNotch ? ' max-lg:ml-0 max-lg:pl-2' : '')
        }
      >
        {onPosition && (
          <Button type='button' size='xs' variant='underline' onClick={onPosition}>
            POSITION · {size}
          </Button>
        )}
        {onContour && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='mr-2 max-lg:mr-auto'
            aria-label={'Edit line · ' + size}
            onClick={onContour}
          >
            EDIT LINE · {size}
          </Button>
        )}
        <Button type='button' size='xs' variant='secondary' onClick={onCancel}>
          CANCEL
        </Button>
        {onNotch && (
          <Button
            type='button'
            size='xs'
            variant={location?.action ? 'secondary' : 'main'}
            disabled={!!notchIssue && !onEditNotch}
            onClick={onEditNotch ?? onNotch}
          >
            {onEditNotch ? 'EDIT NOTCH' : 'NOTCH'}
          </Button>
        )}
        {(!locate || location?.action) && (
          <Button
            type='button'
            size='xs'
            variant='main'
            disabled={!gradeNumber(text) || (entry.live && !locate && !ready)}
            onClick={onPreview}
          >
            {locate ? location?.action : entry.live ? (review ? 'REVIEW' : 'APPLY') : 'PREVIEW'}
          </Button>
        )}
      </div>
    </div>
  );
}

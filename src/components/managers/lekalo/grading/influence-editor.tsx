import { useState } from 'react';
import { Button, Input, Select } from 'ui';
import {
  changeReach,
  openInfluence,
  reachLimit,
  type InfluenceEntry,
  type InfluenceGuide,
  type ReachSide,
} from './influence';
import { gradeNumber } from './rules';
import { strip } from './panels';
import { useDistanceTap } from './distance-input';
import { GradeKeypad } from './keypad';

const display = (mm: number) => String(Number(mm.toFixed(2)));
// Returning an unchanged displayed value must not shorten a measured arc
// or make Apply invalid when its hundredth was rounded up.
function distance(text: string, max: number, previous: number) {
  const n = gradeNumber(text);
  if (n === undefined || n < 0) return;
  if (text === display(previous)) return previous;
  if (n === Number(display(max))) return max;
  return n <= max ? n : undefined;
}
const name = (side: ReachSide) => (side === 'before' ? 'A' : 'B');
type Props = {
  entry: InfluenceEntry;
  guide?: InfluenceGuide;
  onEdit: (e: InfluenceEntry) => void;
};

export function InfluenceKeypad({ entry, guide, onEdit }: Props) {
  const pad = entry.keypad;
  if (!pad || !guide) return null;
  const max = reachLimit(guide, pad.side, entry.linked);
  const current = guide[pad.side === 'before' ? 0 : 1].mm;
  const mm = distance(pad.text, max, current);
  const ok = mm !== undefined;
  const other = guide[pad.side === 'before' ? 1 : 0];
  const close = () => onEdit({ ...entry, keypad: undefined });
  return (
    <GradeKeypad
      key={pad.side}
      max={display(max)}
      tools={
        <div className='flex gap-1'>
          {[-0.1, 0.1].map((step) => (
            <Button
              type='button'
              key={step}
              size='xs'
              variant='secondary'
              disabled={mm === undefined || (step < 0 ? mm <= 0 : mm >= max)}
              onClick={() =>
                onEdit({
                  ...entry,
                  keypad: { ...pad, text: display(Math.min(max, Math.max(0, (mm ?? 0) + step))) },
                })
              }
            >
              {step < 0 ? '−0.1' : '+0.1'}
            </Button>
          ))}
          {!entry.linked && (
            <Button
              type='button'
              size='xs'
              variant='secondary'
              disabled={!ok}
              aria-label={'Next reach ' + name(other.side)}
              onClick={() => {
                if (!ok) return;
                onEdit({
                  ...changeReach(entry, guide, pad.side, mm),
                  keypad: { side: other.side, text: display(other.mm) },
                });
              }}
            >
              → {name(other.side)}
            </Button>
          )}
        </div>
      }
      label={
        entry.id + ' · ' + entry.size + ' · ' + name(pad.side) + ' · 0–' + display(max) + ' mm'
      }
      text={pad.text}
      group={false}
      disabled={!ok}
      onEdit={(text) => onEdit({ ...entry, keypad: { ...pad, text } })}
      onApply={() => {
        if (ok) onEdit(changeReach(entry, guide, pad.side, mm));
      }}
      onCancel={close}
    />
  );
}

export function InfluenceEditor({
  entry,
  guide,
  onEdit,
  onCancel,
  onApply,
}: Props & {
  onCancel: () => void;
  onApply: () => void;
}) {
  const { id, limits, model, size, linked } = entry;
  const touch = useDistanceTap();
  const [detail, setDetail] = useState(false);
  const [typed, setTyped] = useState<{ side: ReachSide; text: string }>();
  const limit = typed && guide ? reachLimit(guide, typed.side, linked) : 0;
  const invalid =
    typed &&
    distance(typed.text, limit, guide?.[typed.side === 'before' ? 0 : 1].mm ?? 0) === undefined;
  const pointOnly = !limits.before.fraction && !limits.after.fraction;
  const reset = () => {
    setTyped(undefined);
    onEdit(openInfluence(model, id, size, true));
  };
  return (
    <div className='flex min-w-0 items-center grade-reach'>
      <div className={strip + ' flex-1 flex-wrap max-h-40 overflow-y-auto gap-x-3'}>
        <b>
          {id} · {size}
        </b>
        {guide?.map(({ side, anchor, mm }) => {
          const value = limits[side];
          const max = reachLimit(guide, side, linked);
          return (
            <label key={side} className='flex items-center gap-1'>
              {name(side)}
              <Input
                className='w-16 text-right tabular-nums'
                aria-label={'Reach ' + name(side) + ' mm'}
                aria-invalid={!!invalid && side === typed?.side}
                disabled={!!entry.keypad || (!!invalid && typed?.side !== side)}
                value={typed?.side === side ? typed.text : display(mm)}
                title={'Toward ' + anchor + ' · max ' + display(max) + ' mm'}
                {...touch(() => {
                  setTyped(undefined);
                  onEdit({ ...entry, keypad: { side, text: display(mm) } });
                })}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const text = e.target.value;
                  const n = distance(text, max, mm);
                  setTyped({ side, text });
                  if (n !== undefined) onEdit(changeReach(entry, guide, side, n));
                }}
                onBlur={() => {
                  if (!invalid) setTyped(undefined);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onCancel();
                  else if (e.key === 'Enter' && !invalid) e.currentTarget.blur();
                  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    setTyped(undefined);
                    onEdit(
                      changeReach(
                        entry,
                        guide,
                        side,
                        Math.max(
                          0,
                          Math.min(
                            max,
                            Math.round((mm + (e.key === 'ArrowUp' ? 0.1 : -0.1)) * 100) / 100,
                          ),
                        ),
                      ),
                    );
                  } else return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
              />
              <span className='text-labelColor tabular-nums'>
                {Math.round(value.fraction * 100)}%
              </span>
            </label>
          );
        })}
        <span>mm</span>
        <Button
          type='button'
          size='xs'
          variant={linked ? 'main' : 'secondary'}
          disabled={!guide || !!invalid}
          title='Match distances on this size using the shorter reach'
          aria-pressed={!!linked}
          onClick={() => {
            if (!guide) return;
            onEdit(
              linked
                ? { ...entry, linked: false }
                : changeReach(
                    { ...entry, linked: true },
                    guide,
                    'before',
                    Math.min(...guide.map((a) => a.mm)),
                  ),
            );
          }}
        >
          A = B
        </Button>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-label='Curve settings'
          aria-expanded={detail}
          onClick={() => setDetail(!detail)}
        >
          {limits.profile.toUpperCase()} {detail ? '▴' : '▾'}
        </Button>
        {invalid && (
          <span role='alert' className='text-error'>
            {name(typed.side)} · 0–{display(limit)} mm
          </span>
        )}
        {detail && (
          <div className='flex basis-full flex-wrap gap-1 items-center'>
            <Select
              native
              className='w-auto max-w-36'
              aria-label='Curve falloff'
              value={limits.profile}
              onChange={(e) =>
                onEdit({
                  ...entry,
                  limits: { ...limits, profile: e.target.value as typeof limits.profile },
                })
              }
            >
              <option value='smooth'>SMOOTH</option>
              <option value='soft'>SOFT</option>
              <option value='linear'>LINEAR</option>
            </Select>
            {guide?.map(({ side, anchor, max }) => {
              const value = limits[side];
              return (
                <div key={side} className='flex items-center gap-1'>
                  <label className='flex items-center gap-1'>
                    {name(side)} → {anchor}
                    <Input
                      type='range'
                      aria-label={'Influence ' + side}
                      value={Math.round(value.fraction * 100)}
                      min={0}
                      max={100}
                      step={1}
                      className='w-24'
                      disabled={!!invalid}
                      onChange={(e) =>
                        onEdit(
                          changeReach(
                            entry,
                            guide,
                            side,
                            Math.min(
                              reachLimit(guide, side, linked),
                              max * (Number(e.target.value) / 100),
                            ),
                          ),
                        )
                      }
                    />
                  </label>
                  <Button
                    type='button'
                    size='xs'
                    aria-label={'Pin tangents ' + side}
                    title='Keep both end directions of this interval'
                    variant={value.pin ? 'main' : 'secondary'}
                    aria-pressed={value.pin}
                    onClick={() =>
                      onEdit({
                        ...entry,
                        limits: { ...limits, [side]: { ...value, pin: !value.pin } },
                      })
                    }
                  >
                    PIN
                  </Button>
                </div>
              );
            })}
            <Button
              type='button'
              size='xs'
              variant={pointOnly ? 'main' : 'secondary'}
              disabled={!!invalid || pointOnly}
              onClick={() =>
                onEdit({
                  ...entry,
                  linked: false,
                  limits: {
                    ...limits,
                    before: { fraction: 0, pin: false },
                    after: { fraction: 0, pin: false },
                  },
                })
              }
            >
              POINT ONLY
            </Button>
            <Button type='button' size='xs' variant='secondary' onClick={reset}>
              RESET
            </Button>
          </div>
        )}
      </div>
      <div className='flex shrink-0 gap-1 pr-2'>
        <Button type='button' size='xs' variant='secondary' onClick={onCancel}>
          CANCEL
        </Button>
        <Button
          type='button'
          size='xs'
          disabled={!guide || !!invalid || guide.some((a) => a.error) || !!entry.keypad}
          onClick={onApply}
        >
          SET CURVE
        </Button>
      </div>
    </div>
  );
}

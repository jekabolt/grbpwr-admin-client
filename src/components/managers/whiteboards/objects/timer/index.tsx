import type { TimerData } from '../../model/objects';
import { useEffect, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Button, Input } from 'ui';
export function BoardTimer({
  data,
  save,
  close,
}: {
  data: TimerData;
  close?: () => void;
  save?: (value: TimerData) => void;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!data.endsAt) return;
    const t = window.setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(t);
  }, [data.endsAt]);
  const remaining = data.endsAt ? Math.max(0, Math.ceil((data.endsAt - now) / 1000)) : data.seconds;
  const [min, sec] = [Math.floor(remaining / 60), remaining % 60];
  function toggle() {
    if (!save) return;
    const t = Date.now();
    tick(t);
    save(
      data.endsAt && remaining
        ? { seconds: remaining }
        : { seconds: data.seconds, endsAt: t + 1000 * data.seconds },
    );
  }
  return (
    <div
      className='flex h-full items-center gap-1 border border-borderColor bg-bgColor p-2'
      onPointerDown={save ? (e) => e.stopPropagation() : undefined}
      onKeyDown={(e) => {
        if (save) e.stopPropagation();
        if (e.key === 'Escape') close?.();
      }}
    >
      {save && !data.endsAt ? (
        [60, 1].map((unit, i) => (
          <Input
            key={unit}
            name={i ? 'seconds' : 'minutes'}
            aria-label={i ? 'Seconds' : 'Minutes'}
            type='number'
            min={0}
            max={i ? 59 : 99}
            className='w-12'
            value={i ? sec : min}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              save({
                seconds:
                  Math.max(0, Math.min(i ? 59 : 99, Number(e.target.value) || 0)) * unit +
                  (i ? min * 60 : sec),
              })
            }
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                toggle();
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const n = Math.max(
                  0,
                  Math.min(
                    i ? 59 : 99,
                    (i ? sec : min) + (e.shiftKey ? 5 : 1) * (e.key === 'ArrowUp' ? 1 : -1),
                  ),
                );
                save({ seconds: n * unit + (i ? min * 60 : sec) });
              }
            }}
          />
        ))
      ) : (
        <span>
          {min}:{String(sec).padStart(2, '0')}
        </span>
      )}
      {save && (
        <Button className='min-h-10 px-2' variant='simpleReverse' onClick={toggle}>
          {data.endsAt && remaining ? 'Pause' : 'Start'}
        </Button>
      )}
      {save && data.endsAt && (
        <Button
          className='min-h-10 px-2'
          variant='simpleReverse'
          onClick={() => save({ seconds: data.seconds })}
        >
          Reset
        </Button>
      )}
    </div>
  );
}

import { Frame, type ViewProps } from '../frame';
export function TimerView(props: ViewProps) {
  const { item, editing } = props;
  return (
    <Frame {...props}>
      {!editing && item.timer && (
        <foreignObject width={item.width} height={item.height} pointerEvents='none'>
          <BoardTimer data={item.timer} />
        </foreignObject>
      )}
    </Frame>
  );
}

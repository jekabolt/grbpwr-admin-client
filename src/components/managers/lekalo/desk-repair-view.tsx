import { useState } from 'react';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import type { ContourOperation } from './contour-session';
import { Command, Fields } from './contour-controls';
import { AtDrawing } from './canvas-input';
import type { RepairTarget, RepairTrial } from './desk-repair';
import { mm } from './contour-review';

export function RepairControls({
  target,
  attempt,
  trial,
  cancel,
}: {
  target: RepairTarget;
  attempt: (op: ContourOperation) => void;
  trial?: RepairTrial;
  cancel: () => void;
}) {
  const touch = useMediaQuery('(any-pointer: coarse)');
  const [pad, setPad] = useState<number>();
  const [right, flip] = useState(true);
  const [width, enter] = useState(
    target.kind === 'outline' && target.profile.defaultMm ? String(target.profile.defaultMm) : '',
  );
  const [mode, choose] = useState(target.kind === 'pair' ? target.modes[0] : undefined);
  const value = Number(width.replace(',', '.'));
  const zero = mode === 'zero';
  return (
    <AtDrawing
      kind='repair'
      target='[data-finding-anchor]'
      avoid='[data-check-select],[data-check-status],[data-check-production],[data-check-dxf]'
    >
      <div data-repair-tools='' className='flex min-w-0 flex-col gap-1 px-2 py-1 text-control'>
        {trial ? (
          <div className='flex items-center justify-between gap-2'>
            <span>{trial.label}</span>
            <Command onClick={cancel}>cancel preview</Command>
          </div>
        ) : target.kind === 'notch' ? (
          <>
            <span>
              Notch {target.item.mark.index + 1} · {mm(target.item.mark.d)} from cut
            </span>
            <div className='flex items-center gap-1'>
              <Command
                onClick={() =>
                  attempt({
                    kind: 'production',
                    repair: { key: target.item.mark.key, action: 'edge' },
                  })
                }
              >
                snap to cut
              </Command>
              {target.item.mark.inside && (
                <Command
                  onClick={() =>
                    attempt({
                      kind: 'production',
                      repair: { key: target.item.mark.key, action: 'internal' },
                    })
                  }
                >
                  use as line
                </Command>
              )}
            </div>
            <span className='text-labelColor'>Or tap another point on the cut.</span>
          </>
        ) : (
          <>
            {target.kind === 'pair' ? (
              <div className='flex items-center gap-1'>
                {target.modes.map((v) => (
                  <Command
                    key={v}
                    pressed={mode === v}
                    onClick={() => {
                      choose(v);
                      setPad(undefined);
                    }}
                  >
                    {v === 'zero' ? 'no allowance' : v === 'inside' ? 'inset stitch' : 'add cut'}
                  </Command>
                ))}
              </div>
            ) : (
              <span>Rebuild cut from stitch line</span>
            )}
            <div className='flex items-center gap-1'>
              {!zero && (
                <Fields
                  items={[
                    {
                      value: width,
                      update: enter,
                      description: 'Allowance width',
                      label: 'mm',
                      unit: 'mm',
                    },
                  ]}
                  onPad={setPad}
                  touch={touch}
                  pad={pad}
                  right={right}
                  flip={() => flip(!right)}
                  floating
                />
              )}
              <Command
                disabled={!zero && !(value >= 0.1 && value <= 100)}
                onClick={() => {
                  setPad(undefined);
                  if (target.kind === 'outline')
                    attempt({
                      kind: 'allowance',
                      profile: { ...target.profile, defaultMm: value },
                    });
                  else if (mode)
                    attempt({
                      kind: 'production',
                      repair: { action: 'pair', mode, mm: zero ? 0 : value },
                    });
                }}
              >
                {zero ? 'show zero allowance' : mode === 'inside' ? 'show stitch' : 'show cut'}
              </Command>
            </div>
          </>
        )}
      </div>
    </AtDrawing>
  );
}

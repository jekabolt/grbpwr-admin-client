import { Button, EmptyCell, Input, Select, ViewSwitch } from 'ui';
import type { ShirtFastener } from '../fasteners';
import {
  type HardwareEntry,
  type Side,
  sides,
  sideTitle,
  hardwareTarget,
  hardwareDraft,
  pairedRule,
} from './hardware';
import { strip, signed } from './panels';
import type { ShirtFixture } from '../fixture';
import { placketButtonRow } from '../button-row-layout';
import { fastenerPoint } from '../fasteners';

export function HardwareReview({
  entry,
  preview,
}: {
  entry: HardwareEntry;
  preview?: ReturnType<typeof hardwareDraft>;
}) {
  const title = entry.rail ? 'PLACKET' : 'FASTENER';
  return (
    <div
      className='grade-matrix flex min-h-0 min-w-0 flex-col overflow-auto bg-bgColor'
      data-grade-fastener-review=''
    >
      <div className={strip + ' sticky top-0 bg-bgColor border-b border-hairline'}>
        <span>
          {title} · {entry.size}
        </span>
        <span className='ml-auto text-labelColor'>mm</span>
      </div>
      {!preview ? (
        <span className='p-2 text-labelColor'>Check both sides before applying.</span>
      ) : (
        <div className='grade-hardware-details shrink-0'>
          <div className='grid grid-cols-3 gap-x-1 gap-y-2 border-b border-hairline p-2 tabular-nums'>
            <span className='text-labelColor'>OFFSET</span>
            {sides.map((s) => (
              <span className='text-right' key={s}>
                {sideTitle(s)}
              </span>
            ))}
            <span className='text-labelColor'>PIECE</span>
            {sides.map((s) => (
              <span className='truncate text-right' key={s}>
                {preview.rule[s].pieceId}
              </span>
            ))}
            {(['x', 'y'] as const).map((axis) => (
              <div key={axis} className='contents'>
                <span className='text-labelColor'>{axis.toUpperCase()}</span>
                {sides.map((s) => (
                  <span className='text-right' key={s}>
                    {signed(preview.rule[s].offset[axis])}
                  </span>
                ))}
              </div>
            ))}
            <span className='text-labelColor'>EDGE</span>
            {sides.map((s) => (
              <span className='text-right' key={s}>
                {preview[s].gap.toFixed(2)}
              </span>
            ))}
          </div>
          {preview.row && (
            <div className='grid grid-cols-4 gap-x-1 gap-y-2 p-2 tabular-nums text-right'>
              <span className='text-left text-labelColor'>PITCH</span>
              <span>BUTTON</span>
              <span>HOLE</span>
              <span>Δ</span>
              {preview.items.map(({ rule, row }, i) => (
                <div key={rule.id} className='contents' data-grade-rail-pair={rule.id}>
                  <span
                    className={
                      'text-left ' + (rule.id === entry.id ? 'font-bold' : 'text-labelColor')
                    }
                  >
                    {entry.rail ? i + 1 : 'PREV'}
                  </span>
                  <span>{row?.a.prev?.toFixed(1) ?? <EmptyCell />}</span>
                  <span>{row?.b.prev?.toFixed(1) ?? <EmptyCell />}</span>
                  <span>{row ? signed(row.alignment) : <EmptyCell />}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function HardwareEditor({
  entry: e,
  pairs,
  fixture,
  ids,
  preview,
  lens,
  toggle,
  onPick,
  onEdit,
  apply,
  cancel,
  remove,
}: {
  entry: HardwareEntry;
  pairs: readonly ShirtFastener[];
  fixture: ShirtFixture;
  ids: string[];
  preview?: ReturnType<typeof hardwareDraft>;
  lens: boolean;
  toggle: () => void;
  onPick: (id: string) => void;
  onEdit: (e: HardwareEntry) => void;
  apply: () => void;
  cancel: () => void;
  remove: () => void;
}) {
  const pair = pairs.find((p) => p.id === e.id);
  const stored = pairedRule(e.model, e.size, e.id);
  const patch = (change: Partial<HardwareEntry>) => onEdit({ ...e, ...change });
  function position(side: Side, axis: 'x' | 'y', value: string) {
    const other = side === 'a' ? 'b' : 'a';
    patch({
      side,
      [side]: { ...e[side], [axis]: value },
      ...(e.coupled ? { [other]: { ...e[other], [axis]: value } } : {}),
    });
  }
  function link() {
    if (e.coupled) {
      patch({ coupled: false });
      return;
    }
    const other = e.side === 'a' ? 'b' : 'a';
    patch({ coupled: true, [other]: { ...e[other], x: e[e.side].x, y: e[e.side].y } });
  }
  const row = preview?.row;
  const rail = placketButtonRow(fixture);
  const canRail = rail.length > 1 && rail.some((p) => p.id === e.id);
  function match(side: Side, value: string) {
    if (!pair) return;
    const drill =
      value && value !== 'add' ? hardwareTarget(e, pair, side).drills[Number(value)] : undefined;
    const origin = fastenerPoint(fixture, pair[side]);
    const position = drill
      ? {
          x: String(+(drill.at.x - origin.x).toFixed(7)),
          y: String(+(drill.at.y - origin.y).toFixed(7)),
        }
      : e[side];
    patch({ side, coupled: drill ? false : e.coupled, [side]: { ...position, match: value } });
  }
  return (
    <div className='flex min-w-0 items-center'>
      <div className='flex-1 min-w-0 max-h-48 overflow-y-auto' data-grade-side-editor={e.side}>
        <div className={strip + ' flex-wrap'}>
          <Select
            native
            className='max-w-40'
            aria-label='Fastener pair'
            disabled={!!e.rail}
            value={e.id}
            onChange={(ev) => onPick(ev.target.value)}
          >
            {ids.map((id, i) => (
              <option key={id} value={id}>
                {i + 1} · {pairs.find((p) => p.id === id)?.name ?? 'MISSING ' + id}
              </option>
            ))}
          </Select>
          {canRail && (
            <>
              <Button
                type='button'
                size='xs'
                variant={e.rail ? 'main' : 'secondary'}
                aria-pressed={!!e.rail}
                onClick={() => patch({ rail: !e.rail })}
              >
                ROW · {rail.length}
              </Button>
              {e.rail && (
                <label className='flex items-center gap-1'>
                  PITCH
                  <Input
                    aria-label='Row pitch'
                    className='w-20'
                    inputMode='decimal'
                    placeholder='KEEP'
                    value={e.step ?? ''}
                    onChange={(ev) => patch({ step: ev.target.value })}
                  />
                  mm
                </label>
              )}
            </>
          )}
          <ViewSwitch<Side>
            label='Fastener side'
            value={e.side}
            onChange={(side) => patch({ side })}
            options={[
              { value: 'a', label: 'BUTTON' },
              { value: 'b', label: 'HOLE' },
            ]}
          />
          <Button
            type='button'
            size='xs'
            variant={e.coupled ? 'main' : 'secondary'}
            aria-pressed={e.coupled}
            onClick={link}
          >
            LINK XY
          </Button>
          <Button
            type='button'
            size='xs'
            variant={lens ? 'main' : 'secondary'}
            aria-pressed={lens}
            onClick={toggle}
          >
            LENS
          </Button>
          {pair && (
            <>
              {(['diameter', 'length', 'angle'] as const).map((field) => (
                <label key={field} className='flex items-center gap-1'>
                  {field === 'diameter' ? 'Ø' : field === 'length' ? 'HOLE' : '°'}
                  <Input
                    className='w-16'
                    aria-label={'Fastener ' + field}
                    value={e[field]}
                    inputMode='decimal'
                    onChange={(ev) => patch({ [field]: ev.target.value })}
                  />
                </label>
              ))}
              <Select
                native
                aria-label='Hole shape'
                className='max-w-32'
                value={e.hole}
                onChange={(ev) => patch({ hole: ev.target.value as HardwareEntry['hole'] })}
              >
                {(['straight', 'keyhole', 'bound', 'round-end'] as const).map((h) => (
                  <option key={h} value={h}>
                    {h.toUpperCase()}
                  </option>
                ))}
              </Select>
            </>
          )}
        </div>
        {pair && (
          <div className={strip + ' flex-wrap'}>
            {sides.map((side) => {
              const t = hardwareTarget(e, pair, side);
              const title = sideTitle(side);
              return (
                <div
                  className='grade-hardware-side flex flex-wrap items-center gap-1'
                  key={side}
                  data-selected={side === e.side}
                >
                  <span className='max-w-36 truncate' title={t.pieceId}>
                    {title} · {t.pieceId} / {t.size}
                  </span>
                  {t.drills.length > 0 && (
                    <Select
                      native
                      className='max-w-32'
                      aria-label={'Match ' + title}
                      value={e[side].match}
                      onChange={(ev) => match(side, ev.target.value)}
                    >
                      <option value=''>MATCH…</option>
                      <option value='add'>ADD</option>
                      {t.drills.map((d, i) => (
                        <option key={i} value={i}>
                          {i + 1} · {d.at.x.toFixed(1)}, {d.at.y.toFixed(1)}
                        </option>
                      ))}
                    </Select>
                  )}
                  {(['x', 'y'] as const).map((axis) => (
                    <label key={axis} className='flex items-center gap-1'>
                      {axis.toUpperCase()}
                      <Input
                        className='w-16'
                        inputMode='decimal'
                        aria-label={title + ' ' + axis.toUpperCase()}
                        value={e[side][axis]}
                        onFocus={() => patch({ side })}
                        onChange={(ev) => position(side, axis, ev.target.value)}
                      />
                    </label>
                  ))}
                </div>
              );
            })}
            {preview && (
              <span data-grade-hardware-clearance='' className='tabular-nums'>
                EDGE {preview.a.gap.toFixed(1)} / {preview.b.gap.toFixed(1)} mm
              </span>
            )}
            {row && !e.rail && (
              <span data-grade-hardware-row='' className='tabular-nums'>
                ROW {row.count}/{row.total} · Δ {signed(row.alignment)} mm · PITCH{' '}
                {sides
                  .map((s) =>
                    [row[s].prev, row[s].next].map((n) => n?.toFixed(1) ?? '–').join(' / '),
                  )
                  .join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>
      <div className='flex flex-col gap-1 px-1'>
        {stored && !e.rail && (
          <Button type='button' size='xs' variant='secondary' onClick={remove}>
            REMOVE RULE
          </Button>
        )}
        <Button type='button' size='xs' variant='secondary' onClick={cancel}>
          CANCEL
        </Button>
        <Button type='button' size='xs' onClick={apply} disabled={!preview}>
          {e.rail ? 'SET ROW' : 'SET PAIR'}
        </Button>
      </div>
    </div>
  );
}

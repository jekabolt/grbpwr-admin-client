import { useState } from 'react';
import { Button, Input, Select, ViewSwitch } from 'ui';
import { switchGuide, type EdgePosition, type PositionAnchor } from './edge-position';
import { gradeNumber } from './rules';

const mm = (value: number) => String(Number(value.toFixed(2)));
type Transfer = { from: EdgePosition; keep: 'corner' | 'distances'; issue?: string };

export function EdgePositionForm({
  anchor,
  ready,
  stale,
  cancel,
  preview,
  keep,
  movement,
}: {
  anchor: PositionAnchor;
  ready: boolean;
  stale: boolean;
  cancel: () => void;
  preview: (edit?: EdgePosition, from?: EdgePosition) => void;
  keep: () => void;
  movement?: number;
}) {
  const { edit, alternative, guideName } = anchor;
  const [opposite, setOpposite] = useState<EdgePosition['opposite']>();
  const [transfer, setTransfer] = useState<Transfer>();
  const { origin, boundary, lengthMm } = opposite && alternative ? alternative : anchor;
  const [end, setEnd] = useState(edit.end);
  const [alongText, setAlong] = useState<string | number>(edit.along);
  const [offsetText, setOffset] = useState<string | number>(edit.inset);
  // Never feed a rounded readout back into a binding on a change of origin.
  const along = typeof alongText === 'number' ? alongText : gradeNumber(alongText);
  const inset = typeof offsetText === 'number' ? offsetText : gradeNumber(offsetText);
  const valid = along !== undefined && inset !== undefined && inset >= 0;
  const changed = (v: EdgePosition) =>
    !!v.opposite ||
    Math.abs(v.along - edit.along) > 1e-8 ||
    Math.abs(v.inset - edit.inset) > 1e-8 ||
    v.end !== edit.end;
  const input = valid ? { ...edit, opposite, end, along, inset } : undefined;
  function changeGuide(from: EdgePosition, mode: Transfer['keep']) {
    try {
      const next = switchGuide(anchor, from, mode);
      setOpposite(next.opposite);
      setEnd(next.end);
      setAlong(next.along);
      setOffset(next.inset);
      setTransfer({ from, keep: mode });
      preview(changed(next) ? next : undefined, from);
    } catch (error) {
      preview();
      setTransfer({
        from,
        keep: mode,
        issue: error instanceof Error ? error.message : String(error),
      });
    }
  }
  function clearPreview() {
    setTransfer(undefined);
    preview();
  }
  return (
    <form
      className='grade-offset-dock gap-y-2'
      aria-label='Position on piece'
      onSubmit={(event) => {
        event.preventDefault();
        if (stale || !input || !changed(input) || transfer?.issue) return;
        if (ready) keep();
        else preview(input);
      }}
    >
      <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
        <div className='flex items-center gap-2'>
          {guideName ? (
            <span>Below {guideName}</span>
          ) : (
            <Select
              native
              aria-label='Measure from'
              className='w-36'
              value={end ? 'end' : 'start'}
              disabled={along === undefined || along < 0 || along > lengthMm}
              onChange={(event) => {
                const reverse = event.currentTarget.value === 'end';
                if (reverse === end || along === undefined) return;
                setEnd(reverse);
                setAlong(lengthMm - along);
                clearPreview();
              }}
            >
              <option value='start'>From {origin(false).toLowerCase()}</option>
              <option value='end'>From {origin(true).toLowerCase()}</option>
            </Select>
          )}
          <Input
            className='w-20'
            inputMode='decimal'
            aria-label='Anchor distance (mm)'
            value={typeof alongText === 'number' ? mm(alongText) : alongText}
            aria-invalid={along === undefined}
            onChange={(e) => {
              setAlong(e.target.value);
              clearPreview();
            }}
          />{' '}
          mm
        </div>
        <div className='flex items-center gap-2'>
          {alternative ? (
            <Select
              native
              aria-label='Offset from'
              className='w-36'
              disabled={!input || stale}
              value={boundary}
              onChange={() => {
                if (input) changeGuide(input, 'corner');
              }}
            >
              <option value='stitching'>From stitching</option>
              <option value='cut'>From cut</option>
            </Select>
          ) : (
            <span>From {boundary}</span>
          )}
          <Input
            className='w-20'
            inputMode='decimal'
            aria-label='Anchor offset (mm)'
            value={typeof offsetText === 'number' ? mm(offsetText) : offsetText}
            aria-invalid={inset === undefined || inset < 0}
            onChange={(e) => {
              setOffset(e.target.value);
              clearPreview();
            }}
          />{' '}
          mm
        </div>
      </div>
      <div
        className={
          transfer
            ? 'flex flex-auto items-center flex-wrap gap-2'
            : 'flex flex-1 items-center flex-wrap gap-2'
        }
      >
        {transfer && (
          <div className='flex items-center flex-wrap gap-2'>
            {transfer.issue ? (
              <>
                <span role='alert' className='text-error'>
                  {transfer.issue}
                </span>
                <Button
                  type='button'
                  variant='underline'
                  size='sm'
                  disabled={stale}
                  onClick={() => changeGuide(transfer.from, 'distances')}
                >
                  Use distances from{' '}
                  {transfer.from.opposite ? anchor.boundary : alternative?.boundary}
                </Button>
              </>
            ) : (
              <ViewSwitch
                label='Keep when changing line'
                disabled={stale}
                value={transfer.keep}
                options={[
                  { value: 'corner', label: 'Keep corner' },
                  { value: 'distances', label: 'Keep distances' },
                ]}
                onChange={(mode) => changeGuide(transfer.from, mode)}
              />
            )}
            {ready && movement !== undefined && (
              <output aria-label='Corner movement' className='text-highlightColor'>
                {movement < 0.005 ? 'Corner fixed' : 'Moved ' + mm(movement) + ' mm'}
              </output>
            )}
          </div>
        )}
        <div className='ml-auto flex gap-1'>
          <Button type='button' variant='surface' size='sm' onClick={cancel}>
            CANCEL
          </Button>
          <Button
            type='submit'
            variant='main'
            size='sm'
            disabled={stale || !input || !changed(input) || !!transfer?.issue}
          >
            {!ready
              ? 'PREVIEW'
              : opposite
                ? boundary === 'cut'
                  ? 'USE CUT'
                  : 'USE STITCHING'
                : 'KEEP POSITION'}
          </Button>
        </div>
      </div>
    </form>
  );
}

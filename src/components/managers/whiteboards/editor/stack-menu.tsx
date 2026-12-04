import { Button, GenericPopover } from 'ui';
import type { Point } from '../model/camera';

const commands = [
  ['Bring to front', true, true],
  ['Bring forward', true, false],
  ['Send backward', false, false],
  ['Send to back', false, true],
] as const;

export function StackMenu({
  at,
  close,
  run,
}: {
  at: Point;
  close: () => void;
  run: (forward: boolean, end: boolean) => void;
}) {
  return (
    <div className='fixed' style={{ left: at.x, top: at.y }}>
      <GenericPopover
        open
        onOpenChange={(v) => {
          if (!v) close();
        }}
        openElement={null}
        noTail
        triggerProps={{ tabIndex: -1, 'aria-label': 'Object order' }}
        contentProps={{
          align: 'start',
          'aria-label': 'Object order',
          onCloseAutoFocus: (e) => e.preventDefault(),
        }}
      >
        <div className='grid'>
          {commands.map(([label, forward, end]) => (
            <Button
              key={label}
              variant='simpleReverse'
              onClick={() => {
                run(forward, end);
                close();
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </GenericPopover>
    </div>
  );
}

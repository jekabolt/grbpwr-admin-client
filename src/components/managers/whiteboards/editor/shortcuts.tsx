import { Fragment } from 'react';
import { GenericPopover } from 'ui';

const navigation = [
  ['Select', 'V'],
  ['Hand', 'H'],
  ['Pan', 'Space + drag'],
  ['Zoom at cursor', 'Mod + wheel'],
  ['Reset zoom', 'Shift + 0'],
  ['Fit board', 'Shift + 1'],
  ['Fit selection', 'Shift + 2'],
  ['Toggle selection', 'Shift + click'],
  ['Clear selection', 'Esc'],
];

const editing = [
  ['Sticky', 'S'],
  ['Shape', 'R'],
  ['Text', 'T'],
  ['Edit text', 'Enter'],
  ['Finish editing', 'Esc'],
  ['Next sticky', 'Mod + Enter'],
  ['Duplicate', 'Mod + D'],
  ['Drag copy', 'Alt + drag'],
  ['Delete', 'Delete / Backspace'],
  ['Undo', 'Mod + Z'],
  ['Redo', 'Mod + Shift + Z'],
  ['Backward / forward', '[ / ]'],
  ['Back / front', 'Mod + [ / ]'],
];

export function Shortcuts({ writable }: { writable: boolean }) {
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  return (
    <GenericPopover
      title='Keyboard shortcuts'
      openElement='Shortcuts'
      triggerProps={{
        className: 'text-small underline',
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        },
      }}
      contentProps={{
        'aria-label': 'Keyboard shortcuts',
        align: 'end',
        onKeyDown: (event) => event.stopPropagation(),
      }}
    >
      {(writable ? [navigation, editing] : [navigation]).map((rows) => (
        <dl key={rows[0][0]} className='grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-1 text-small'>
          {rows.map(([action, keys]) => (
            <Fragment key={action}>
              <dt>{action}</dt>
              <dd className='text-right'>
                <kbd>{keys.replace('Mod', modifier)}</kbd>
              </dd>
            </Fragment>
          ))}
        </dl>
      ))}
    </GenericPopover>
  );
}

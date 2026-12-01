import { Fragment, useState, useEffect } from 'react';
import { GenericPopover } from 'ui';

const navigation = [
  ['Shortcut help', 'HelpKey + Shift + ?'],
  ['Next / previous region', 'RegionKey / Shift + RegionKey'],
  ['Browse board objects', 'Tab / Shift + Tab'],
  ['Find on board', 'Mod + F'],
  ['Select all', 'Mod + A'],
  ['Select', 'V'],
  ['Hand', 'H'],
  ['Zoom in / out', '+ / −'],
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
  ['Rectangle / ellipse', 'R / O'],
  ['Section', 'Shift + S'],
  ['Table', 'Shift + T'],
  ['Code block', 'Backtick'],
  ['Marker / highlight', 'M / Shift + M'],
  ['Washi tape', 'W'],
  ['Erase stroke', 'Shift + Delete'],
  ['Straight line', 'L'],
  ['Elbow connector', 'X / Shift + L'],
  ['Sticker library', 'OptionKey + 2'],
  ['Local emote', 'Shift + stamp'],
  ['Stamp', 'E'],
  ['Place image', 'Mod + Shift + K'],
  ['Comment pin', 'C'],
  ['Text alignment', 'Mod + OptionKey + L / T / R'],
  ['Remove container', 'Mod + Backspace'],
  ['Quick actions', 'Mod + / or Mod + P'],
  ['Copy / cut / paste', 'Mod + C / X / V'],
  ['Bold', 'Mod + B'],
  ['Strikethrough', 'Mod + Shift + X'],
  ['Paste plain text', 'Mod + Shift + V'],
  ['Link text', 'Mod + Shift + U'],
  ['Numbered / bullet list', 'Mod + Shift + 7 / 8'],
  ['Indent list', 'Tab / Shift + Tab'],
  ['Group', 'Mod + G'],
  ['Ungroup', 'Mod + Shift + G'],
  ['Lock / unlock', 'Mod + Shift + L'],
  ['Nudge', 'Arrow keys'],
  ['Large nudge', 'Shift + arrows'],
  ['Text', 'T'],
  ['Edit text', 'Enter'],
  ['Finish editing', 'Esc'],
  ['Quick create', 'Mod + Enter'],
  ['Duplicate', 'Mod + D'],
  ['Drag to duplicate', 'OptionKey + drag'],
  ['Delete', 'Delete / Backspace'],
  ['Undo', 'Mod + Z'],
  ['Redo', 'Mod + Shift + Z'],
  ['Backward / forward', 'Mod + [ / Mod + ]'],
  ['Back / front', '[ / ]'],
];

const table = [
  ['Focus cell', 'Mod + OptionKey + Space'],
  ['Edit cell', 'Enter'],
  ['Next / previous', 'Tab / Shift + Tab'],
  ['Select range', 'Shift + arrows'],
  ['Select row / column', 'Mod + arrows'],
  ['Insert row below', 'OptionKey + Enter'],
  ['Insert row above', 'OptionKey + Shift + Enter'],
  ['Insert column', 'OptionKey + [ / ]'],
  ['Resize row / column', 'OptionKey + arrows'],
  ['Large resize', 'OptionKey + Shift + arrows'],
  ['Move row / column', 'Mod + Shift + arrows'],
];
const contextual = [
  ['Select section children', 'Enter'],
  ['Select parent section', 'Shift + Enter'],
  ['Stamp selection', 'Mod + Enter'],
  ['Mind map child', 'Mod + Enter'],
  ['Mind map sibling', 'Mod + Shift + Enter'],
  ['Position stamp / line', 'Arrow keys'],
  ['Place stamp / endpoint', 'Enter'],
  ['Select grid handles', 'Shift + click'],
  ['Swap grid positions', 'Mod + drag handle'],
  ['Straight stroke', 'Shift + drag'],
  ['Adjust timer', '↑ / ↓'],
  ['Five-unit adjustment', 'Shift + ↑ / ↓'],
  ['Start timer', 'Enter'],
];

export function Shortcuts({ writable }: { writable: boolean }) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.shiftKey && (mac ? e.ctrlKey : e.altKey) && (e.code === 'Slash' || e.key === '?')) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mac]);
  const groups: Record<string, string[][]> = writable
    ? { Navigation: navigation, Editing: editing, Tables: table, Tools: contextual }
    : { Navigation: navigation };
  return (
    <GenericPopover
      open={open}
      onOpenChange={setOpen}
      className='w-80 max-w-[95vw]'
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
      {Object.entries(groups).map(([name, rows]) => (
        <section key={name}>
          <h3 className='pt-2 text-micro uppercase'>{name}</h3>
          <dl className='grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-1 text-small'>
            {rows.map(([action, keys]) => (
              <Fragment key={action}>
                <dt>{action}</dt>
                <dd className='text-right'>
                  <kbd>
                    {keys
                      .replaceAll('RegionKey', mac ? 'F6' : 'Ctrl + F6')
                      .replaceAll('Mod', mac ? '⌘' : 'Ctrl')
                      .replaceAll('OptionKey', mac ? '⌥ Option' : 'Alt')
                      .replace('HelpKey', mac ? 'Control' : 'Alt')}
                  </kbd>
                </dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
    </GenericPopover>
  );
}

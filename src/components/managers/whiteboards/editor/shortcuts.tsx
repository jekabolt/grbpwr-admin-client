import { Fragment, useEffect, useState } from 'react';
import { create } from 'zustand';
import { Button, Close } from 'ui';
import { cn } from 'lib/utility';

// FigJam's keyboard shortcuts sheet: a dark band under the canvas (the canvas shrinks, the dock
// rides above it), tabs along its top, three columns of rows with key caps. Rows use FigJam's
// wording where we have the same command, plus the keys only our board has. Keys are written
// with Mac glyphs, caps split by spaces, alternatives by " & " (shown as "and").

type Group = { title?: string; rows: [label: string, keys: string][] };

const TABS: Record<string, Group[]> = {
  Tools: [
    {
      rows: [
        ['Select tool', 'V'],
        ['Hand tool', 'H'],
        ['Sticky note', 'S'],
        ['Rectangle', 'R'],
        ['Ellipse', 'O'],
        ['Line', 'L'],
        ['Connector', 'X & ⇧ L'],
        ['Marker', 'M'],
        ['Highlighter', '⇧ M'],
        ['Washi tape', 'W'],
        ['Eraser', '⇧ ⌫'],
        ['Text tool', 'T'],
        ['Table', '⇧ T'],
        ['Section', '⇧ S'],
        ['Libraries', '⌥ 2'],
        ['Place image…', '⇧ ⌘ K'],
        ['Emote/Stamp wheel', 'E'],
        ['Code block', '`'],
        ['View comments', 'C'],
      ],
    },
  ],
  View: [
    {
      rows: [
        ['Pan', 'Space drag'],
        ['Zoom at cursor', '⌘ wheel'],
        ['Zoom in', '+'],
        ['Zoom out', '–'],
        ['Zoom to 100%', '⇧ 0'],
        ['Zoom to fit', '⇧ 1'],
        ['Zoom to selection', '⇧ 2'],
      ],
    },
  ],
  Text: [
    {
      rows: [
        ['Bold', '⌘ B'],
        ['Create link', '⇧ ⌘ U'],
        ['Strikethrough', '⇧ ⌘ X'],
        ['Turn into a list', '⇧ ⌘ 7 & 8'],
        ['Small', '⌥ ⌘ 0'],
        ['Medium', '⌥ ⌘ 4'],
        ['Large', '⌥ ⌘ 3'],
        ['Extra large', '⌥ ⌘ 2'],
        ['Huge', '⌥ ⌘ 1'],
        ['Text align left', '⌥ ⌘ L'],
        ['Text align center', '⌥ ⌘ T'],
        ['Text align right', '⌥ ⌘ R'],
        ['Increase and decrease indentation', '⇥ & ⇧ ⇥'],
        ['Paste as plain text', '⇧ ⌘ V'],
      ],
    },
  ],
  Edit: [
    {
      rows: [
        ['Copy', '⌘ C'],
        ['Cut', '⌘ X'],
        ['Paste', '⌘ V'],
        ['Paste to replace', '⇧ ⌘ R'],
        ['Duplicate', '⌘ D'],
        ['Duplicate by dragging', '⌥ drag'],
        ['Delete', '⌫'],
        ['Bring forward', '⌘ ]'],
        ['Send backward', '⌘ ['],
        ['Bring to front', ']'],
        ['Send to back', '['],
        ['Group selection', '⌘ G'],
        ['Ungroup', '⇧ ⌘ G'],
        ['Wrap in new section', '⌘ S'],
        ['Remove section', '⌘ ⌫'],
        ['Lock/Unlock selection', '⇧ ⌘ L'],
        ['Unlock all objects', '⌥ ⇧ ⌘ L'],
        ['Nudge', '← ↑ → ↓ & ⇧'],
        ['Find', '⌘ F'],
        ['Select all', '⌘ A'],
        ['Select inverse', '⇧ ⌘ A'],
        ['Undo', '⌘ Z'],
        ['Redo', '⇧ ⌘ Z'],
        ['Actions', '⌘ K & ⌘ /'],
      ],
    },
  ],
  Accessibility: [
    {
      rows: [
        ['Select next sibling', '⇥'],
        ['Select previous sibling', '⇧ ⇥'],
        ['Select parent', '⇧ ↩'],
        ['Select children', '↩'],
        ['Focus the next area', 'F6'],
        ['Focus the previous area', '⇧ F6'],
        ['Deselect', 'Esc'],
      ],
    },
  ],
  Advanced: [
    { title: 'While editing shape or sticky…', rows: [['New shape or sticky', '⌘ ↩']] },
    {
      title: 'While text, shape, or sticky is selected…',
      rows: [
        ['Edit text', '↩'],
        ['Finish editing', 'Esc'],
      ],
    },
    { title: 'While stamping…', rows: [['Stamp on selection', '⌘ ↩']] },
    {
      title: 'While a mind map node is selected…',
      rows: [
        ['Add child', '⌘ ↩'],
        ['Add sibling', '⇧ ⌘ ↩'],
      ],
    },
    {
      title: 'Layout',
      rows: [
        ['Align left/right', '⌥ A & D'],
        ['Align top/bottom', '⌥ W & S'],
        ['Align centers', '⌥ H & V'],
        ['Tidy up', '⌃ ⌥ T'],
        ['Distribute horizontal/vertical', '⌃ ⌥ H & V'],
        ['Flip image horizontal/vertical', '⇧ H & V'],
        ['Straight connector or line', '⇧ drag'],
      ],
    },
    {
      title: 'While a table is selected…',
      rows: [
        ['Edit table', '⌘ ⌥ Space'],
        ['Edit cell', '↩'],
        ['Next/previous cell', '⇥ & ⇧ ⇥'],
        ['Select range', '⇧ ← ↑ → ↓'],
        ['Select row/column', '⌘ ← ↑ → ↓'],
        ['Insert row below/above', '⌥ ↩ & ⌥ ⇧ ↩'],
        ['Insert column left/right', '⌥ [ & ]'],
        ['Resize row/column', '⌥ ← ↑ → ↓'],
        ['Move row/column', '⇧ ⌘ ← ↑ → ↓'],
      ],
    },
    {
      title: 'While a timer is selected…',
      rows: [
        ['Adjust time', '↑ & ↓'],
        ['Adjust by five', '⇧ ↑ & ↓'],
        ['Start timer', '↩'],
      ],
    },
  ],
};
/** A viewer cannot edit, so only the tabs about looking around stay. */
const VIEWER_TABS = ['View', 'Accessibility'];

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const PC: Record<string, string> = { '⌘': 'Ctrl', '⌥': 'Alt', '⌃': 'Ctrl', '⇧': 'Shift' };

/** Open state shared by the pill link, the sheet, ⌃⇧? and the actions palette. */
export const useShortcutsSheet = create<{ open: boolean; toggle: () => void }>((set) => ({
  open: false,
  toggle: () => set((s) => ({ open: !s.open })),
}));

/** The "Shortcuts" link in the top-right pill. */
export function OpenShortcuts() {
  const { open, toggle } = useShortcutsSheet();
  return (
    <Button
      aria-expanded={open}
      onClick={toggle}
      className='text-small underline [@media(pointer:coarse)]:min-h-11'
    >
      Shortcuts
    </Button>
  );
}

function Keys({ keys }: { keys: string }) {
  return (
    <span className='flex shrink-0 items-center gap-1'>
      {keys.split(' & ').map((alt, i) => (
        <Fragment key={i}>
          {i > 0 && <span>and</span>}
          {alt.split(' ').map((cap, j) => (
            <kbd
              key={j}
              className='flex h-5.5 min-w-5.5 items-center justify-center rounded-xs border border-(--fj-on-dark-muted) px-1 text-small'
            >
              {mac ? cap : PC[cap] ?? cap}
            </kbd>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

/** The sheet itself: the last child of the board page, so the canvas above it shrinks. */
export function ShortcutsSheet({ writable }: { writable: boolean }) {
  const { open, toggle } = useShortcutsSheet();
  const tabs = Object.keys(TABS).filter((t) => writable || VIEWER_TABS.includes(t));
  const [tab, setTab] = useState(tabs[0]);
  const shown = tabs.includes(tab) ? tab : tabs[0];
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.shiftKey && (mac ? e.ctrlKey : e.altKey) && (e.code === 'Slash' || e.key === '?')) {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [toggle]);
  if (!open) return null;
  return (
    <section
      role='dialog'
      aria-label='Keyboard shortcuts'
      className='flex h-60 shrink-0 flex-col bg-(--fj-dark) text-small text-(--fj-surface)'
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle();
      }}
    >
      <div className='flex border-b border-(--fj-dark-hover)'>
        <div role='tablist' aria-label='Shortcut groups' className='mx-auto flex'>
          {tabs.map((name) => (
            <Button
              key={name}
              role='tab'
              aria-selected={name === shown}
              onClick={() => setTab(name)}
              className={cn(
                'h-9.5 border-x border-transparent px-6 text-(--fj-on-dark-muted) hover:text-(--fj-surface)',
                name === shown &&
                  '-mb-px border-(--fj-dark-hover) bg-(--fj-dark) text-(--fj-surface)',
              )}
            >
              {name}
            </Button>
          ))}
        </div>
        <Close
          aria-label='Close keyboard shortcuts'
          onClick={toggle}
          className='size-9.5 text-(--fj-on-dark-muted) hover:text-(--fj-surface) hover:no-underline'
        />
      </div>
      <div role='tabpanel' aria-label={shown} className='min-h-0 flex-1 overflow-auto'>
        {/* Columns fill top to bottom, as FigJam's do; a group title stays with its first row.
            The scroll lives outside, so the columns balance instead of spilling sideways. */}
        <div className='mx-auto max-w-5xl columns-3 gap-x-16 px-6 py-3'>
          {TABS[shown].map((group, i) => (
            <Fragment key={i}>
              {group.title && (
                <h3 className='break-after-avoid pt-3 text-(--fj-on-dark-muted)'>{group.title}</h3>
              )}
              {group.rows.map(([label, keys]) => (
                <div
                  key={label}
                  className='flex h-10 break-inside-avoid items-center justify-between gap-4'
                >
                  <span>{label}</span>
                  <Keys keys={keys} />
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </section>
  );
}

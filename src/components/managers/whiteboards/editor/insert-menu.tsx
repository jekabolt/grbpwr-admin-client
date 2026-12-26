import { useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from 'lib/utility';
import { Button, Input } from 'ui';
import { normaliseLink } from '../model/objects';

// FigJam's "+" in the toolbar opens "More": objects that have no tool button of their own, plus
// media and links. Spec waits for its own task; stickers and templates are marketplace content.

type Entry = { name: string; hint: string; icon: ReactNode; run: () => void };

const ROW =
  'ui-hit flex w-full items-center gap-3 rounded-(--fj-radius-small) p-1.5 text-left text-(--fj-ink) hover:bg-(--fj-hover) press:bg-(--fj-line) press:text-(--fj-ink)';

function Tile({ children }: { children: ReactNode }) {
  return (
    <span className='flex size-8 shrink-0 items-center justify-center rounded-(--fj-radius-small) border border-(--fj-line)'>
      <svg
        aria-hidden
        width='16'
        height='16'
        viewBox='0 0 16 16'
        fill='none'
        stroke='currentColor'
        strokeWidth='1.3'
      >
        {children}
      </svg>
    </span>
  );
}

export function InsertMenu({
  writable,
  mindmap,
  code,
  timer,
  media,
  library,
  link,
}: {
  writable: boolean;
  mindmap: () => void;
  code: () => void;
  timer: () => void;
  media: () => void;
  library: () => void;
  link: (href: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState('');
  const href = normaliseLink(address);
  function close() {
    setOpen(false);
    setLinking(false);
    setAddress('');
  }
  function done(run: () => void) {
    close();
    run();
  }
  const entries: Entry[] = [
    {
      name: 'Mind map',
      hint: 'Branch ideas out from one topic',
      icon: <path d='M2 8h4m0 0l4-4h4M6 8l4 4h4' />,
      run: () => done(mindmap),
    },
    {
      name: 'Code block',
      hint: 'Share a snippet of code',
      icon: <path d='M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5' />,
      run: () => done(code),
    },
    {
      name: 'Timer',
      hint: 'Keep the session on time',
      icon: (
        <>
          <circle cx='8' cy='9' r='5' />
          <path d='M8 9V6.5M6.5 2h3' />
        </>
      ),
      run: () => done(timer),
    },
    {
      name: 'Media',
      hint: 'Add images from this device',
      icon: (
        <>
          <rect x='2' y='3' width='12' height='10' rx='1' />
          <path d='M2 11l3.5-3.5L9 11l2-2 3 3' />
        </>
      ),
      run: () => done(media),
    },
    {
      name: 'Library',
      hint: 'Insert images or DXF patterns',
      icon: <path d='M1.5 4h5l1-2H14v11H1.5ZM2 6h12' />,
      run: () => done(library),
    },
    {
      name: 'Links',
      hint: 'Add a link from across the web',
      icon: (
        <path d='M7 9a3 3 0 004 .3l2-2a3 3 0 00-4.3-4.3L7.5 4M9 7a3 3 0 00-4-.3l-2 2a3 3 0 004.3 4.3L8.5 12' />
      ),
      run: () => setLinking(true),
    },
  ];

  return (
    <span className='relative flex max-md:static'>
      <Button
        title='Widgets, stickers, templates and more'
        aria-label='More'
        aria-expanded={open}
        disabled={!writable}
        onClick={() => (open ? close() : setOpen(true))}
        className={cn(
          // FigJam's "+" is the one round, grey-filled button on the bar.
          'ui-hit ml-1 flex size-8 items-center justify-center rounded-full disabled:opacity-40',
          open
            ? 'bg-(--fj-accent) text-(--fj-surface) press:bg-(--fj-accent-pressed) press:text-(--fj-surface)'
            : 'bg-(--fj-hover) text-(--fj-ink) hover:bg-(--fj-line) press:bg-(--fj-line) press:text-(--fj-ink)',
        )}
      >
        <svg aria-hidden width='18' height='18' viewBox='0 0 16 16' stroke='currentColor'>
          <path d='M8 2.5v11M2.5 8h11' strokeWidth='1.2' />
        </svg>
      </Button>
      {open && (
        <div
          role='dialog'
          aria-label='More'
          className='absolute bottom-full right-0 mb-3 grid max-h-[60dvh] w-72 max-md:max-w-full gap-0.5 overflow-y-auto overscroll-contain max-md:left-0 max-md:mx-auto rounded-(--fj-radius) bg-(--fj-surface) p-2 shadow-(--fj-elevation-400)'
          onKeyDown={(e: KeyboardEvent) => {
            // Typing here must not reach the board's single-key shortcuts.
            e.stopPropagation();
            if (e.key === 'Escape') close();
          }}
        >
          {linking ? (
            <form
              className='grid gap-2 p-1.5'
              onSubmit={(e) => {
                e.preventDefault();
                if (href) done(() => link(href));
              }}
            >
              <label className='grid gap-1 text-small text-(--fj-ink)'>
                Paste a link
                <Input
                  autoFocus
                  name='board-link'
                  placeholder='https://'
                  value={address}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setAddress(e.target.value)}
                />
              </label>
              <Button
                type='submit'
                disabled={!href}
                className='ui-hit h-8 rounded-(--fj-radius-small) bg-(--fj-accent) px-3 text-small text-(--fj-surface) disabled:opacity-40 press:bg-(--fj-accent-pressed) press:text-(--fj-surface)'
              >
                Add link
              </Button>
            </form>
          ) : (
            entries.map((entry) => (
              <Button key={entry.name} className={ROW} onClick={entry.run}>
                <Tile>{entry.icon}</Tile>
                <span className='grid'>
                  <span className='text-small'>{entry.name}</span>
                  <span className='text-micro text-(--fj-ink-muted)'>{entry.hint}</span>
                </span>
              </Button>
            ))
          )}
        </div>
      )}
    </span>
  );
}

import { useState, type ChangeEvent, type ReactNode } from 'react';

import { Button, ClockIcon, GenericPopover, Glyph, Input } from 'ui';
import { normaliseLink } from '../model/objects';

type Entry = { name: string; hint: string; icon: ReactNode; run: () => void };

const ROW =
  'ui-hit flex w-full items-center gap-2 p-1.5 text-left text-textColor hover:bg-pageBg press:bg-pageBg press:text-textColor';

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
      icon: <Glyph name='mind-map' />,
      run: () => done(mindmap),
    },
    {
      name: 'Code block',
      hint: 'Share a snippet of code',
      icon: <Glyph name='code' />,
      run: () => done(code),
    },
    {
      name: 'Timer',
      hint: 'Keep the session on time',
      icon: <ClockIcon aria-hidden className='size-5' />,
      run: () => done(timer),
    },
    {
      name: 'Media',
      hint: 'Add images from this device',
      icon: <Glyph name='photo' />,
      run: () => done(media),
    },
    {
      name: 'Library',
      hint: 'Insert images or DXF patterns',
      icon: <Glyph name='folder' />,
      run: () => done(library),
    },
    {
      name: 'Links',
      hint: 'Add a link from across the web',
      icon: <Glyph name='link' />,
      run: () => setLinking(true),
    },
  ];

  return (
    <GenericPopover
      anchorToToolbar
      noTail
      title='More'
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      triggerProps={{ asChild: true }}
      className='w-72 max-w-[calc(100vw-1rem)]'
      contentProps={{ side: 'top', align: 'end', sideOffset: 8, 'aria-label': 'More' }}
      openElement={
        <Button
          title='More'
          aria-label='More'
          disabled={!writable}
          variant={open ? 'main' : 'secondary'}
          size='sm'
          className='flex size-8 items-center justify-center p-0'
        >
          <Glyph name='plus' />
        </Button>
      }
    >
      <div className='grid gap-0.5'>
        {linking ? (
          <form
            className='grid gap-2 p-1.5'
            onSubmit={(e) => {
              e.preventDefault();
              if (href) done(() => link(href));
            }}
          >
            <label className='grid gap-1 text-small text-textColor'>
              Paste a link
              <Input
                autoFocus
                name='board-link'
                placeholder='https://'
                value={address}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setAddress(e.target.value)}
              />
            </label>
            <Button type='submit' disabled={!href} variant='main' size='sm'>
              Add link
            </Button>
          </form>
        ) : (
          entries.map((entry) => (
            <Button key={entry.name} className={ROW} onClick={entry.run}>
              {entry.icon}
              <span className='grid'>
                <span className='text-small uppercase'>{entry.name}</span>
                <span className='text-micro text-labelColor'>{entry.hint}</span>
              </span>
            </Button>
          ))
        )}
      </div>
    </GenericPopover>
  );
}

import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { Button, Text } from 'ui';
import { type FolderNode, folderPath } from '../hooks/useLibraryFolders';
import { TOP_JUMP_HOLD_MS } from './drag';
import { type FolderLoc, FolderNameInput, useFolderDrop } from './folders';

/** Crumbs as drop targets: `target` 0 is the top (out of every folder). */
export type CrumbDrop = {
  accepts: (target: number) => boolean;
  onDrop: (target: number) => void;
};

/** An earlier part of the path: the title's type, grey, inks on hover. */
const CRUMB =
  'h-auto max-w-full shrink-0 whitespace-normal [overflow-wrap:anywhere] border-0 p-0 text-lg font-bold normal-case text-labelColor hover:text-textColor';
const SLASH = 'text-lg text-borderColor';
/** Inside a picker the path is body text: the modal's own title is the heading. */
const CRUMB_COMPACT =
  'h-auto max-w-full shrink-0 whitespace-normal [overflow-wrap:anywhere] border-0 p-0 text-textBaseSize normal-case text-labelColor hover:text-textColor';
const SLASH_COMPACT = 'text-textBaseSize text-borderColor';

/**
 * An earlier part of the path. During a library drag it is a drop target (hot = 2px ink
 * outline), and holding the drag on it for half a second opens that place; the drag goes on.
 */
function Crumb({
  label,
  target,
  drop,
  onGo,
  compact = false,
  phone,
}: {
  label: string;
  target: number;
  drop?: CrumbDrop;
  onGo: () => void;
  compact?: boolean;
  phone: boolean;
}) {
  const { over, handlers } = useFolderDrop(
    drop ? { accepts: () => drop.accepts(target), onDrop: () => drop.onDrop(target) } : undefined,
  );
  const timer = useRef<number | null>(null);
  const goRef = useRef(onGo);
  goRef.current = onGo;
  useEffect(() => {
    if (!over) return;
    timer.current = window.setTimeout(() => goRef.current(), TOP_JUMP_HOLD_MS);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
    };
  }, [over]);
  return (
    <span
      {...handlers}
      className={phone ? 'inline-flex max-w-1/2 shrink-0' : 'inline-flex max-w-full shrink-0'}
    >
      <Button
        variant='default'
        title={label}
        className={`ui-hit ${compact ? CRUMB_COMPACT : CRUMB} ${over ? 'text-textColor outline outline-2 outline-textColor' : ''}`}
        onClick={onGo}
      >
        {phone ? <span className='truncate'>{label}</span> : label}
      </Button>
    </span>
  );
}

/**
 * The page title as a path: `library / lookbook / ss27`, nothing else (owner OK 05.12, «3 toolbar»):
 * the open folder's rename / move / delete live in the toolbar's «folder» menu. While `renaming`,
 * the last segment is the name field (Enter saves, Esc cancels). Phone: one line that scrolls sideways.
 */
export function Headline({
  loc,
  byId,
  phone,
  renaming,
  onRenamingChange,
  onGo,
  onRename,
  drop,
  extra,
  compact = false,
}: {
  loc: FolderLoc;
  byId: Map<number, FolderNode>;
  phone: boolean;
  /** The toolbar's «folder · rename» turns the last segment into the name field. */
  renaming: boolean;
  onRenamingChange: (on: boolean) => void;
  onGo: (loc: FolderLoc) => void;
  onRename: (id: number, name: string) => Promise<unknown>;
  /** During a library drag: every earlier crumb takes the drop. */
  drop?: CrumbDrop;
  /** Right end of the title row: the section's other doors. */
  extra?: ReactNode;
  compact?: boolean;
}) {
  const slash = compact ? SLASH_COMPACT : SLASH;
  const path = typeof loc === 'number' ? folderPath(byId, loc) : [];
  const folder = path[path.length - 1];
  const title = loc === 'unfiled' ? 'unfiled' : folder ? folder.name : 'library';

  // Reveal the beginning of the current name when a long parent pushes it off screen.
  // Leave the path scrollable, without moving the page or following manual panning.
  const pathRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = pathRef.current;
    const heading = bar?.querySelector('h1');
    if (!phone || !bar || !heading) return;
    const reveal = () => {
      const start =
        heading.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft;
      bar.scrollLeft = Math.max(0, start - bar.clientWidth / 3);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [phone, loc, title, renaming]);

  const current =
    folder && renaming ? (
      <FolderNameInput
        initial={folder.name}
        className='min-w-0 max-w-sm flex-auto basis-60 shrink-0'
        onCancel={() => onRenamingChange(false)}
        onSave={async (name) => {
          await onRename(folder.id, name);
          onRenamingChange(false);
        }}
      />
    ) : (
      <Text
        component='h1'
        size={compact ? undefined : 'large'}
        title={title}
        className={`min-w-0 ${folder ? '' : 'uppercase'} ${phone ? 'shrink-0' : 'max-w-full [overflow-wrap:anywhere]'} ${compact ? '' : 'font-bold'}`}
      >
        {title}
      </Text>
    );

  return (
    <div
      ref={pathRef}
      className={`flex min-w-0 items-center gap-1.5 ${
        phone ? 'flex-nowrap overflow-x-auto whitespace-nowrap [scrollbar-width:none]' : 'flex-wrap'
      }`}
    >
      {loc !== 'all' && (
        <>
          <Crumb
            phone={phone}
            label='library'
            target={0}
            drop={drop}
            compact={compact}
            onGo={() => onGo('all')}
          />
          <span className={slash}>/</span>
        </>
      )}
      {path.slice(0, -1).map((n) => (
        <Fragment key={n.id}>
          <Crumb
            phone={phone}
            label={n.name}
            target={n.id}
            drop={drop}
            compact={compact}
            onGo={() => onGo(n.id)}
          />
          <span className={slash}>/</span>
        </Fragment>
      ))}
      {current}
      {extra && <span className='ml-auto flex shrink-0 items-center gap-2.5'>{extra}</span>}
    </div>
  );
}

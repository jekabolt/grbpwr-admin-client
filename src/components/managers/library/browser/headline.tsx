import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { Button, Close, Text } from 'ui';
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
  'h-auto shrink-0 border-0 p-0 font-bold normal-case text-labelColor hover:text-textColor';

/**
 * An earlier part of the path. During a library drag it is a drop target (hot = 2px ink
 * outline), and holding the drag on it for half a second opens that place; the drag goes on.
 */
function Crumb({
  label,
  target,
  drop,
  onGo,
}: {
  label: string;
  target: number;
  drop?: CrumbDrop;
  onGo: () => void;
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
    <span {...handlers} className='inline-flex shrink-0'>
      <Button
        variant='default'
        className={`${CRUMB} ${over ? 'text-textColor outline outline-2 outline-textColor' : ''}`}
        onClick={onGo}
      >
        {label}
      </Button>
    </span>
  );
}

/**
 * The page title as a path: `library / lookbook / ss27`. The last segment is the open folder:
 * click it to rename (Enter saves, Esc cancels); × deletes it (its contents go up a level or to unfiled); «move» puts it
 * under another folder. Phone: the same path on one line that scrolls sideways.
 */
export function Headline({
  loc,
  byId,
  phone,
  editable,
  onGo,
  onRename,
  onDelete,
  onMove,
  drop,
  extra,
}: {
  loc: FolderLoc;
  byId: Map<number, FolderNode>;
  phone: boolean;
  editable: boolean;
  onGo: (loc: FolderLoc) => void;
  onRename: (id: number, name: string) => Promise<unknown>;
  onDelete: (id: number) => void;
  onMove: (node: FolderNode) => void;
  /** During a library drag: every earlier crumb takes the drop. */
  drop?: CrumbDrop;
  /** Right end of the title row: the section's other doors. */
  extra?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const path = typeof loc === 'number' ? folderPath(byId, loc) : [];
  const folder = path[path.length - 1];
  const title = loc === 'unfiled' ? 'unfiled' : folder ? folder.name : 'library';

  const current =
    folder && editable && editing ? (
      <FolderNameInput
        initial={folder.name}
        className='min-w-0 max-w-sm flex-1'
        onCancel={() => setEditing(false)}
        onSave={async (name) => {
          await onRename(folder.id, name);
          setEditing(false);
        }}
      />
    ) : folder && editable ? (
      <Button
        variant='default'
        className='h-auto border-0 p-0 font-bold normal-case'
        onClick={() => setEditing(true)}
      >
        {title}
      </Button>
    ) : (
      <Text component='h1' className='font-bold'>
        {title}
      </Text>
    );

  const tools = folder && editable && !editing && (
    <>
      <Close aria-label='delete folder' onClick={() => onDelete(folder.id)} />
      <Button variant='underline' size='xs' onClick={() => onMove(folder)}>
        move
      </Button>
    </>
  );

  return (
    <div
      className={`flex min-w-0 items-center gap-1.5 ${
        phone ? 'flex-nowrap overflow-x-auto whitespace-nowrap [scrollbar-width:none]' : 'flex-wrap'
      }`}
    >
      {loc !== 'all' && (
        <>
          <Crumb label='library' target={0} drop={drop} onGo={() => onGo('all')} />
          <span className='text-borderColor'>/</span>
        </>
      )}
      {path.slice(0, -1).map((n) => (
        <Fragment key={n.id}>
          <Crumb label={n.name} target={n.id} drop={drop} onGo={() => onGo(n.id)} />
          <span className='text-borderColor'>/</span>
        </Fragment>
      ))}
      {current}
      {tools}
      {extra && <span className='ml-auto flex shrink-0 items-center gap-2.5'>{extra}</span>}
    </div>
  );
}

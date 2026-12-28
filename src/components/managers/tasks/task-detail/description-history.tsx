import { LoadError } from 'components/shared/load-error';
import { PersonLabel } from 'components/people/person';
import { format } from 'date-fns';
import { cn } from 'lib/utility';
import { useMemo, useState } from 'react';
import { WordDiffText, wordDiff } from 'components/shared/word-diff';
import { Button, SkeletonBlocks, Text } from 'ui';
import type { TaskDescriptionVersion } from '../api/types';
import { useTaskDescriptionVersions } from '../hooks/useTasks';

// История описания — режим `history` блока описания (вариант 3 макета, ок владельца 16.12):
// слева заходы правки (кто, когда), справа разница выбранного захода с предыдущим —
// добавленное зелёным подчёркнутым, удалённое красным зачёркнутым. `restore` записывает
// текст захода как новое описание обычной правкой — история при этом не теряется.

/** Короткое «когда» одной строкой с автором (макет Ho49tU5755WwipWZRtJBwm, вариант 1):
 * now · 5 min · 3 h · 2 d, старше недели — дата. Полная дата — в `title` и над разницей. */
function when(at: string) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h`;
  if (min < 7 * 24 * 60) return `${Math.floor(min / (24 * 60))} d`;
  return format(d, 'MMM d').toLowerCase();
}

function stamp(at: string) {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : format(d, 'MMM d, HH:mm').toLowerCase();
}

export function DescriptionHistory({
  taskId,
  canWrite,
  onRestore,
}: {
  taskId: number;
  canWrite: boolean;
  /** Записывает текст захода как описание; `true` — записано. */
  onRestore: (text: string) => Promise<boolean>;
}) {
  const { data: versions, isLoading, isError, refetch } = useTaskDescriptionVersions(taskId, true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);

  const list: TaskDescriptionVersion[] = versions ?? [];
  const index = Math.max(
    0,
    list.findIndex((v) => v.id === selectedId),
  );
  const selected = list[index];
  const previous = list[index + 1];
  const parts = useMemo(
    () => (selected ? wordDiff(previous?.description ?? '', selected.description) : []),
    [selected, previous],
  );

  if (isLoading) return <SkeletonBlocks height={32} />;
  if (isError && !versions) return <LoadError subject='description history' retry={refetch} />;
  if (!selected) {
    return (
      <Text size='micro' variant='label' component='span'>
        No history.
      </Text>
    );
  }

  async function restore() {
    if (!selected || restoring) return;
    setRestoring(true);
    try {
      if (await onRestore(selected.description)) setSelectedId(null);
    } finally {
      setRestoring(false);
    }
  }

  // ВАРИАНТ 1 МАКЕТА (владелец 17.12): слева «кто · когда» одной строкой, выбранная — чёрная с
  // чертой слева; справа дата, restore (только у старой версии) и тихая разница. На телефоне
  // список стоит над текстом.
  return (
    <div className='grid min-w-0 gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-0'>
      <ul className='max-h-[40dvh] min-w-0 overflow-y-auto border-b border-hairline pb-2 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-3'>
        {list.map((v, i) => (
          <li key={v.id}>
            <Button
              type='button'
              variant='simpleReverse'
              disabled={restoring}
              onClick={() => setSelectedId(v.id)}
              aria-current={i === index || undefined}
              title={stamp(v.at)}
              className={cn(
                'ui-menu-row flex min-h-11 w-full min-w-0 items-center justify-between gap-2 border-l-2 px-2 text-left sm:[@media(pointer:fine)]:min-h-8',
                i === index
                  ? 'border-textColor text-textColor'
                  : 'border-transparent text-labelColor hover:text-textColor',
              )}
            >
              <Text size='micro' component='span' className='min-w-0 truncate text-inherit'>
                <PersonLabel handle={v.author || undefined} short />
              </Text>
              <Text size='micro' component='span' className='shrink-0 text-inherit'>
                {when(v.at)}
              </Text>
            </Button>
          </li>
        ))}
      </ul>
      <div className='min-w-0 [overflow-wrap:anywhere] sm:pl-4'>
        <div className='mb-3 flex items-baseline justify-between gap-2 border-b border-hairline pb-1.5'>
          <Text size='micro' variant='label' component='span'>
            {stamp(selected.at)}
          </Text>
          {canWrite && index > 0 && (
            <Button
              type='button'
              variant='underline'
              size='xs'
              className='ui-menu-row'
              loading={restoring}
              onClick={restore}
            >
              restore
            </Button>
          )}
        </div>
        <WordDiffText parts={parts} quiet />
      </div>
    </div>
  );
}

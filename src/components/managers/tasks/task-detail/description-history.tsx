import { PersonLabel } from 'components/people/person';
import { format, formatDistanceToNow } from 'date-fns';
import { cn } from 'lib/utility';
import { useMemo, useState } from 'react';
import { Button, SkeletonRows, Text } from 'ui';
import type { TaskDescriptionVersion } from '../api/types';
import { useTaskDescriptionVersions } from '../hooks/useTasks';

// История описания — режим `history` блока описания (вариант 3 макета, ок владельца 16.12):
// слева заходы правки (кто, когда), справа разница выбранного захода с предыдущим —
// добавленное зелёным подчёркнутым, удалённое красным зачёркнутым. `restore` записывает
// текст захода как новое описание обычной правкой — история при этом не теряется.

type Part = { kind: 'same' | 'ins' | 'del'; text: string };

/** Разница по словам (LCS по словам и пробелам между ними). Описания короткие — квадрат терпим. */
export function wordDiff(before: string, after: string): Part[] {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const n = a.length;
  const m = b.length;
  // Длинный текст — без поиска общего: весь старый удалён, весь новый добавлен.
  if (n * m > 4_000_000) {
    return [
      { kind: 'del', text: before },
      { kind: 'ins', text: after },
    ];
  }
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: Part[] = [];
  const push = (kind: Part['kind'], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) push('same', a[i++]), j++;
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) push('del', a[i++]);
    else push('ins', b[j++]);
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('ins', b[j++]);
  return out;
}

function when(at: string) {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : formatDistanceToNow(d, { addSuffix: true });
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
  const { data: versions, isLoading } = useTaskDescriptionVersions(taskId, true);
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

  if (isLoading) return <SkeletonRows widths={['60%', '90%', '75%']} />;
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

  return (
    <div className='grid min-w-0 gap-4 sm:grid-cols-4'>
      <ul className='min-w-0 sm:col-span-1 sm:border-r sm:border-hairline sm:pr-3'>
        {list.map((v, i) => (
          <li key={v.id}>
            <Button
              type='button'
              variant='simpleReverse'
              onClick={() => setSelectedId(v.id)}
              aria-current={i === index || undefined}
              className={cn(
                'flex w-full min-w-0 flex-col items-start gap-0.5 py-1.5 text-left',
                i === index ? 'text-textColor' : 'text-labelColor hover:text-textColor',
              )}
            >
              <Text size='micro' component='span' className='min-w-0 max-w-full truncate'>
                <PersonLabel handle={v.author || undefined} short />
                {i === 0 && <span className='ml-2 text-labelColor'>now</span>}
              </Text>
              <Text
                size='nano'
                variant='label'
                component='span'
                className='shrink-0'
                title={stamp(v.at)}
              >
                {when(v.at)}
              </Text>
            </Button>
          </li>
        ))}
      </ul>
      <div className='min-w-0 sm:col-span-3'>
        <div className='mb-3 flex items-baseline justify-between gap-2'>
          <Text size='nano' variant='label' component='span'>
            {stamp(selected.at)}
          </Text>
          {canWrite && index > 0 && (
            <Button
              type='button'
              variant='underline'
              size='xs'
              disabled={restoring}
              onClick={restore}
            >
              restore
            </Button>
          )}
        </div>
        <Text component='p' className='whitespace-pre-wrap break-words'>
          {parts.map((p, k) =>
            p.kind === 'ins' ? (
              <ins key={k} className='text-success underline underline-offset-2'>
                {p.text}
              </ins>
            ) : p.kind === 'del' ? (
              <del key={k} className='text-error line-through'>
                {p.text}
              </del>
            ) : (
              <span key={k}>{p.text}</span>
            ),
          )}
        </Text>
      </div>
    </div>
  );
}

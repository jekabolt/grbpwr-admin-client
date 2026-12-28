import { useInfiniteQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import type { TechCardSnapshotListItem } from 'api/proto-http/admin';
import { techCardKeys } from 'components/managers/tech-cards/components/useTechCardQuery';
import { useMemo, useRef, useState } from 'react';
import { Button, FoldCaret, GroupLabel, Text } from 'ui';

const PAGE_SIZE = 24;

export type CurrentTechCardVersion = {
  createdAt?: string;
  authorLabel?: string;
};

export function useTechCardSnapshots(techCardId: number | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [...techCardKeys.detail(techCardId!), 'snapshots'],
    queryFn: ({ pageParam }: { pageParam: number }) =>
      adminService.ListTechCardSnapshots({
        techCardId: techCardId!,
        pageSize: PAGE_SIZE,
        beforeSnapshotId: pageParam || undefined,
      }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextBeforeSnapshotId || undefined,
    enabled: !!techCardId && enabled,
    staleTime: 30_000,
  });
}

function validDate(value: string | undefined, fallback: Date): Date {
  const date = value ? new Date(value) : fallback;
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function parsedDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(date: Date, now: Date): string {
  if (dayKey(date) === dayKey(now)) return 'today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(yesterday)) return 'yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toLocaleLowerCase();
}

function timeLabel(date: Date): string {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function numericDateLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
}

function authorLabel(value: string | undefined): string {
  const label = value?.trim() || 'you';
  return label.includes('@') ? label.slice(0, label.indexOf('@')) : label;
}

/** Ordinary server labels stay server labels; the chip merely enforces its three-word budget. */
export function shortVersionChanges(values: readonly string[] | undefined, fallback = 'saved') {
  const out: string[] = [];
  let words = 0;
  for (const raw of values ?? []) {
    const label = raw.trim().replace(/\s+/g, ' ');
    if (!label) continue;
    const parts = label.split(' ');
    if (out.length === 0 && parts.length > 3) return parts.slice(0, 3).join(' ');
    if (words + parts.length > 3) break;
    out.push(label);
    words += parts.length;
  }
  if (out.length > 0) return out.join(' · ');
  const clean = fallback.trim().replace(/\s+/g, ' ');
  return clean.split(' ').slice(0, 3).join(' ') || 'saved';
}

type VersionRow = {
  key: string;
  snapshotId?: number;
  date: Date;
  author: string;
  fullAuthor?: string;
  details?: string;
  changes: string;
  pinned: boolean;
  current: boolean;
};

function utcDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute
    ? date
    : null;
}

function restoredDateFromChanges(
  changes: readonly string[] | undefined,
  restoreCreatedAt: string | undefined,
): Date | null {
  const match = (changes ?? [])
    .map((change) => /^restored\s+(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})$/i.exec(change.trim()))
    .find((value) => value !== null);
  const restoreDate = parsedDate(restoreCreatedAt);
  if (!match || !restoreDate) return null;

  const [, day, month, hour, minute] = match;
  const parts = [day, month, hour, minute].map(Number);
  const restoreYear = restoreDate.getUTCFullYear();
  let date = utcDate(restoreYear, parts[1], parts[0], parts[2], parts[3]);
  if (!date || date.getTime() > restoreDate.getTime()) {
    date = utcDate(restoreYear - 1, parts[1], parts[0], parts[2], parts[3]);
  }
  return date;
}

export function restoredLabel(item: TechCardSnapshotListItem, items: TechCardSnapshotListItem[]) {
  const match = /^restore:(\d+)$/i.exec(item.reason?.trim() ?? '');
  if (!match) return null;
  const target = items.find((candidate) => candidate.snapshotId === Number(match[1]));
  const date =
    parsedDate(target?.createdAt) ?? restoredDateFromChanges(item.changes, item.createdAt);
  if (!date) return 'restored';
  return `restored ${numericDateLabel(date)} ${timeLabel(date)}`;
}

function rowsOf(
  items: TechCardSnapshotListItem[],
  current: CurrentTechCardVersion,
  now: Date,
): VersionRow[] {
  const currentDate = validDate(current.createdAt, now);
  return [
    {
      key: 'current',
      date: currentDate,
      author: authorLabel(current.authorLabel),
      fullAuthor: current.authorLabel,
      changes: 'saved',
      pinned: false,
      current: true,
    },
    ...items.map((item, index) => ({
      key: `snapshot-${item.snapshotId ?? index}`,
      snapshotId: item.snapshotId,
      date: validDate(item.createdAt, currentDate),
      author: authorLabel(item.authorLabel),
      fullAuthor: item.authorLabel,
      details: item.changes?.join(' · ') || item.reason,
      changes:
        restoredLabel(item, items) ?? shortVersionChanges(item.changes, item.reason || 'saved'),
      pinned: !!item.pinned,
      current: false,
    })),
  ];
}

export function VersionHistoryList({
  items,
  current,
  canRestore,
  loading,
  failed,
  hasMore,
  loadingMore,
  onMore,
  onRestore,
  now = new Date(),
}: {
  items: TechCardSnapshotListItem[];
  current: CurrentTechCardVersion;
  canRestore: boolean;
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onRestore: (snapshotId: number) => Promise<void>;
  now?: Date;
}) {
  const restoring = useRef(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const groups = useMemo(() => {
    const grouped = new Map<string, VersionRow[]>();
    for (const row of rowsOf(items, current, now)) {
      const label = dayLabel(row.date, now);
      grouped.set(label, [...(grouped.get(label) ?? []), row]);
    }
    return [...grouped.entries()].map(([day, rows]) => ({ day, rows }));
  }, [current, items, now]);

  const restore = async (row: VersionRow) => {
    if (!row.snapshotId || restoring.current || !canRestore) return;
    restoring.current = true;
    setRestoringId(row.snapshotId);
    try {
      await onRestore(row.snapshotId);
    } finally {
      restoring.current = false;
      setRestoringId(null);
    }
  };

  return (
    <div data-version-list>
      {groups.map((group, groupIndex) => (
        <div key={group.day}>
          <GroupLabel flush={groupIndex === 0}>{group.day}</GroupLabel>
          <ol>
            {group.rows.map((row) => (
              <li
                key={row.key}
                className='flex min-w-0 items-start gap-2 border-b border-hairline py-1 last:border-b-0'
                data-version-row={row.current ? 'current' : row.snapshotId}
              >
                <details className='group min-w-0 flex-1'>
                  <summary className='flex list-none items-center gap-2'>
                    <Text size='micro' component='span' className='shrink-0 tabular-nums'>
                      {timeLabel(row.date)}
                    </Text>
                    <span className='min-w-0 flex-1'>
                      <Text size='micro' component='span' className='block truncate'>
                        {row.changes}
                      </Text>
                      <Text
                        size='micro'
                        variant='label'
                        component='span'
                        className='block truncate'
                      >
                        {row.author}
                      </Text>
                    </span>
                    {row.pinned && (
                      <Text size='nano' variant='label' component='span'>
                        pinned
                      </Text>
                    )}
                    <FoldCaret open='details' />
                  </summary>
                  <div className='select-text py-1 text-micro whitespace-pre-wrap [overflow-wrap:anywhere]'>
                    <div className='text-labelColor'>{row.fullAuthor || row.author}</div>
                    {row.details && <div>{row.details}</div>}
                  </div>
                </details>
                {row.current ? (
                  <Text
                    size='nano'
                    variant='label'
                    component='span'
                    className='shrink-0 self-center'
                  >
                    current
                  </Text>
                ) : (
                  <Button
                    type='button'
                    variant='underline'
                    size='xs'
                    className='shrink-0'
                    disabled={!canRestore || restoringId !== null}
                    loading={restoringId === row.snapshotId}
                    onClick={() => void restore(row)}
                    data-restore-version={row.snapshotId}
                  >
                    restore
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}

      {loading ? (
        <Text size='micro' variant='label' component='p' className='py-1' data-versions-loading>
          loading versions
        </Text>
      ) : failed ? (
        <Text size='micro' variant='label' component='p' className='py-1' data-versions-error>
          versions unavailable
        </Text>
      ) : null}

      {hasMore ? (
        <Button
          type='button'
          variant='underline'
          size='xs'
          className='mt-1'
          disabled={loadingMore}
          onClick={onMore}
          data-versions-more
        >
          more
        </Button>
      ) : null}
    </div>
  );
}

import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { gb, storageOf, storagePct } from 'components/console/model';
import { formatBytes } from 'components/managers/files/utils/format';
import { Progress, Text } from 'ui';

export const storageKeys = { mine: () => ['team', 'storage'] as const };

const storageSize = (bytes: number) =>
  bytes >= 1024 ** 3 ? `${gb(bytes)} gb` : formatBytes(bytes);

/** Keep usage next to the workspace title. Only capped teams have a fill level. */
export function WorkspaceStorage() {
  const q = useQuery({
    queryKey: storageKeys.mine(),
    queryFn: () => adminService.GetTeamStorage({}),
  });
  if (!q.data) return null;
  const s = storageOf({ storageUsedBytes: q.data.usedBytes, storageCapBytes: q.data.capBytes });
  if (!s.used && !s.cap) return null; // nothing counted here (teams mode off)
  return (
    <div className='order-last flex w-full flex-wrap items-center gap-x-2 gap-y-1 sm:order-none sm:w-auto sm:border-l sm:border-borderColor sm:pl-3'>
      <Text component='span' variant={s.full ? 'errorLabel' : 'label'}>
        {s.full ? 'storage full' : 'storage'}
      </Text>
      <Text component='span' className='tabular-nums'>
        {storageSize(s.used)}
        {s.cap > 0 && ` / ${storageSize(s.cap)}`}
      </Text>
      {s.cap > 0 && (
        <div aria-hidden className='w-24'>
          <Progress value={storagePct(s)} className={s.full ? '[&>div]:bg-error' : undefined} />
        </div>
      )}
    </div>
  );
}

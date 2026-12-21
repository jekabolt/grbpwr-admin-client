import { useMyProfile } from 'components/managers/accounts/profile/parts';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { personTag } from 'components/people/directory';
import { monster } from 'components/people/monsters';
import { savedMonster } from 'components/people/monster-image';
import { PatternFace } from 'components/people/pattern-face';
import { Avatar } from 'ui';

export function WorkspaceTag() {
  const { account } = usePermissions();
  const profile = useMyProfile(60_000).data?.profile;
  const tag = personTag({
    username: profile?.publicUsername ?? '',
    handle: account?.username ?? '',
  });
  return tag ? (
    <span className='block w-full truncate text-micro text-labelColor' title={tag}>
      {tag}
    </span>
  ) : null;
}

export function WorkspaceAvatar({ size, preview }: { size: number; preview?: number }) {
  const { account } = usePermissions();
  const profile = useMyProfile(60_000).data?.profile;
  const id = preview ?? savedMonster(profile?.avatarUrl);
  return id === undefined ? (
    <Avatar
      name={profile?.publicUsername || account?.username || profile?.email || 'me'}
      title=''
      src={profile?.avatarUrl}
      size={size}
    />
  ) : (
    <PatternFace {...monster(id)} size={size} />
  );
}

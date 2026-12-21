import { useMyProfile } from 'components/managers/accounts/profile/parts';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { monster } from 'components/people/monsters';
import { savedMonster } from 'components/people/monster-image';
import { PatternFace } from 'components/people/pattern-face';
import { Avatar } from 'ui';

export function WorkspaceTag() {
  const { account } = usePermissions();
  const profile = useMyProfile(60_000).data?.profile;
  const username = profile?.publicUsername?.trim() || account?.username?.trim();
  if (!username) return null;
  const tag = username.includes('@') ? username : `@${username}`;
  return (
    <span className='block w-full truncate text-micro text-labelColor' title={tag}>
      {tag}
    </span>
  );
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

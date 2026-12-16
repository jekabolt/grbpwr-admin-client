import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { usePeopleDirectory } from 'components/people/directory';
import { useMemo, useRef, useState } from 'react';
import { createMention, type MentionPerson, type MentionUi } from './mention';

/**
 * Люди воркспейса для «@» (ListAdmins, один кэш на панель) и вошедший — для подсветки своего.
 * Расширение создаётся один раз и читает их по ссылке: пересоздавать редактор на приход списка
 * нельзя (сбросило бы каретку и историю).
 */
export function useMentionSource() {
  const { byHandle } = usePeopleDirectory();
  const { account } = usePermissions();
  const people = useMemo<MentionPerson[]>(
    () =>
      [...byHandle.values()].map((a) => {
        const handle = a.username ?? '';
        return {
          handle,
          label: a.name?.trim() || handle,
          role: a.specialties?.[0] ?? '',
          avatarUrl: a.avatarUrl ?? '',
        };
      }),
    [byHandle],
  );
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const meRef = useRef('');
  meRef.current = account?.username ?? '';
  const [ui, setUi] = useState<MentionUi | null>(null);
  const extension = useMemo(
    () =>
      createMention({
        people: () => peopleRef.current,
        me: () => meRef.current,
        onUi: setUi,
      }),
    [],
  );
  const peopleKey = `${meRef.current}|${people.length}`;
  return { extension, ui, peopleKey };
}

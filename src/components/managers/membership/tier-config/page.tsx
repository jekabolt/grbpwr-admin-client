import { useDockBottom } from 'hooks/useDockBottom';
import { TierConfigEntry } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { useEffect, useRef, useState } from 'react';
import { errorSentence, isRefusal } from 'components/shared/notify-failure';
import {
  Toolbar,
  BackLink,
  Button,
  CalloutBox,
  Input,
  Section,
  SectionStack,
  Text,
  useDoneFlash,
  Loader,
} from 'ui';
import { useTierConfig, useUpdateTierConfig } from '../utils/hooks';
import { formatTierLabel } from '../utils/tier-utils';

export function TierConfig() {
  const { data, isLoading, isError, error } = useTierConfig();
  const update = useUpdateTierConfig();
  const [entries, setEntries] = useState<TierConfigEntry[]>([]);
  const { canWrite } = usePermissions();
  const saveBarRef = useRef<HTMLDivElement>(null);
  const saved = useDoneFlash();
  // The server's refusal of the config stands on the page until the next save.
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = () => {
    setRefusal(null);
    update.mutate(entries, {
      onSuccess: saved.flash,
      onError: (e) => isRefusal(e) && setRefusal(errorSentence(e, 'not saved')),
    });
  };
  useDockBottom(saveBarRef, [entries.length > 0]);

  useEffect(() => {
    if (data?.entries) setEntries(data.entries.map((e) => ({ ...e })));
  }, [data]);

  const patchEntry = (index: number, patch: Partial<TierConfigEntry>) => {
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  };

  const dirty = JSON.stringify(entries) !== JSON.stringify(data?.entries ?? []);

  const numberOrZero = (v: string) => (v === '' ? 0 : Number(v));

  return (
    <div className='flex flex-col w-full gap-gutter pb-24'>
      <Toolbar layout='page' className='justify-start'>
        <BackLink to={ROUTES.members}>members</BackLink>
        <Text variant='uppercase' size='large'>
          tier configuration
        </Text>
      </Toolbar>

      <Text variant='inactive' size='small'>
        Changing thresholds does not auto-rebalance existing memberships. Changes are logged to the
        config audit log.
      </Text>

      {isLoading && <Loader label='loading tier…' />}
      {isError && (
        <Text variant='error'>{error instanceof Error ? error.message : 'Failed to load'}</Text>
      )}

      <SectionStack>
        {entries.map((entry, index) => (
          <Section
            key={entry.tierCode ?? index}
            title={formatTierLabel(entry.tierCode, entry.displayName)}
            action={
              entry.isInviteOnly ? (
                <span className='inline-block px-1.5 py-0.5 bg-textColor text-bgColor'>
                  <Text className='!text-bgColor'>invite-only</Text>
                </span>
              ) : undefined
            }
          >
            <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3'>
              <div className='flex flex-col gap-1'>
                <Input
                  name={`display-${index}`}
                  type='text'
                  value={entry.displayName ?? ''}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    patchEntry(index, { displayName: e.target.value })
                  }
                  placeholder='display name'
                  aria-label='display name'
                  title='display name'
                />
              </div>

              {entry.hasMinSpend && (
                <div className='flex flex-col gap-1'>
                  <Text variant='inactive' size='small'>
                    Min spend (€ / 12mo)
                  </Text>
                  <Input
                    name={`spend-${index}`}
                    type='number'
                    value={entry.minSpendEur ?? 0}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      patchEntry(index, { minSpendEur: numberOrZero(e.target.value) })
                    }
                  />
                </div>
              )}

              <div className='flex flex-col gap-1'>
                <Text variant='inactive' size='small'>
                  Expiration (days)
                </Text>
                <Input
                  name={`exp-${index}`}
                  type='number'
                  value={entry.expirationDays ?? 0}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    patchEntry(index, { expirationDays: numberOrZero(e.target.value) })
                  }
                />
              </div>

              <div className='flex flex-col gap-1'>
                <Text variant='inactive' size='small'>
                  Reminder (days before)
                </Text>
                <Input
                  name={`rem-${index}`}
                  type='number'
                  value={entry.reminderDaysBefore ?? 0}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    patchEntry(index, { reminderDaysBefore: numberOrZero(e.target.value) })
                  }
                />
              </div>

              {entry.hasWelcomePackSlots && (
                <div className='flex flex-col gap-1'>
                  <Text variant='inactive' size='small'>
                    Welcome-pack slots left
                  </Text>
                  <Input
                    name={`wp-${index}`}
                    type='number'
                    value={entry.welcomePackSlots ?? 0}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      patchEntry(index, { welcomePackSlots: numberOrZero(e.target.value) })
                    }
                  />
                </div>
              )}
            </div>
          </Section>
        ))}
      </SectionStack>

      {refusal && (
        <CalloutBox tone='error'>
          <Text size='micro' component='span' role='alert'>
            <b>not saved</b> · {refusal}
          </Text>
        </CalloutBox>
      )}

      {canWrite(SECTION.members) && entries.length > 0 && (
        <div
          ref={saveBarRef}
          className='fixed inset-x-0 bottom-0 z-40 flex flex-col gap-1 border-t border-borderColor bg-bgColor px-2.5 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] md:flex-row md:items-center md:justify-between md:gap-3'
        >
          dirty &&{' '}
          <Text variant='inactive' size='small'>
            unsaved changes
          </Text>
          <div className='flex gap-1 max-md:[&>button]:min-w-0 max-md:[&>button]:flex-1 md:ml-auto md:gap-2'>
            <Button
              variant='secondary'
              size='lg'
              className='uppercase cursor-pointer'
              onClick={() => setEntries((data?.entries ?? []).map((e) => ({ ...e })))}
              disabled={!dirty}
            >
              reset
            </Button>
            <Button
              variant='main'
              size='lg'
              className='uppercase cursor-pointer'
              onClick={save}
              done={saved.on}
              disabled={!dirty && !saved.on}
              loading={update.isPending}
            >
              save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

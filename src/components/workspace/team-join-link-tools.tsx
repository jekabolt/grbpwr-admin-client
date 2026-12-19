import { useSnackBarStore } from 'lib/stores/store';
import { useEffect, useState } from 'react';
import { Button, ConfirmationModal, Row, Text } from 'ui';
import { memberRefusal } from './model';
import type { PeopleActions } from './use-people';
import { useTeamJoinLink } from './use-people';

// The join link after the invite form, in words (mockup «пароль за тремя точками»): `copy link`
// copies the team's link, `new link` asks first (the old link and its pending requests go off),
// then copies the new one. A green `copied` stays beside them for a moment.

/**
 * Safari drops the click's permission after a network wait, so the clipboard write starts inside
 * the click with a pending blob; writeText is the fallback (same route as the kit's copy button).
 */
async function copyLater(resolve: () => Promise<string>) {
  const pending = resolve();
  let written: Promise<void> | null = null;
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const blob = pending.then((t) => new Blob([t], { type: 'text/plain' }));
      blob.catch(() => undefined);
      written = navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    }
  } catch {
    written = null;
  }
  const value = await pending.catch((e: unknown) => {
    written?.catch(() => undefined);
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { phase: 'resolve' });
  });
  try {
    if (!written) throw new Error('no clipboard item');
    await written;
  } catch {
    await navigator.clipboard.writeText(value);
  }
}

const isResolve = (e: unknown) => (e as { phase?: string } | null)?.phase === 'resolve';

const LINK = 'h-[1.625rem] whitespace-nowrap text-textColor';

const OFF = (
  <Text component='span' variant='errorLabel'>
    off
  </Text>
);

export function TeamJoinLinkTools({ rotate }: { rotate: PeopleActions['rotateJoinLink'] }) {
  const joinLink = useTeamJoinLink();
  const { showMessage } = useSnackBarStore();
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = (resolve: () => Promise<string>, refused: string) =>
    copyLater(resolve).then(
      () => setCopied(true),
      (e: unknown) => showMessage(memberRefusal(e, isResolve(e) ? refused : 'not copied'), 'error'),
    );

  const current = async () => {
    const link = joinLink.data?.link ?? (await joinLink.refetch()).data?.link;
    if (!link) throw new Error('missing link');
    return link;
  };

  const fresh = async () => {
    const link = (await rotate.mutateAsync()).link;
    if (!link) throw new Error('missing link');
    return link;
  };

  return (
    <span className='inline-flex items-center gap-2.5 md:ml-2 max-md:min-h-8 max-md:basis-full'>
      <Button
        variant='underline'
        type='button'
        className={LINK}
        onClick={() => copy(current, 'not copied')}
      >
        copy link
      </Button>
      <Button
        variant='underline'
        type='button'
        className={LINK}
        disabled={rotate.isPending}
        onClick={() => setAsking(true)}
      >
        new link
      </Button>
      {copied && (
        <Text
          component='span'
          size='micro'
          className='whitespace-nowrap text-success'
          role='status'
        >
          copied
        </Text>
      )}
      <ConfirmationModal
        open={asking}
        onOpenChange={(o) => !o && setAsking(false)}
        onCancel={() => setAsking(false)}
        title='new link'
        confirmLabel='new link'
        cancelLabel='cancel'
        width='sm'
        lowercase
        sheet
        onConfirm={() => void copy(fresh, 'not rotated')}
      >
        <Row label='old link' value={OFF} />
        <Row label='pending' value={OFF} />
      </ConfirmationModal>
    </span>
  );
}

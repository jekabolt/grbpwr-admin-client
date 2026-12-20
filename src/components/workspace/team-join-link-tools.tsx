import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useEffect, useState } from 'react';
import { Button, ConfirmationModal, CopyIcon, Row, Text } from 'ui';
import { memberRefusal } from './model';
import { DotsMenu } from './person-parts';
import type { PeopleActions } from './use-people';
import { useTeamJoinLink } from './use-people';

// The join link (mockup v7.4, «копирует сразу»): a square with the copy icon after `invite`, the
// height and frame of the button, copies the team's link and fills ink for a moment. `new link`
// sits behind the dots of the `people` head and asks first (the old link and its pending
// requests go off), then copies the new one. The link starts off: the `link` switch beside
// `new link` turns it on, and the square shows only while it is on.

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

const OFF = (
  <Text component='span' variant='errorLabel'>
    off
  </Text>
);

/** The square for the invite line and the dots for the block head, sharing one copy state. */
export function useJoinLinkTools(
  rotate: PeopleActions['rotateJoinLink'],
  setEnabled: PeopleActions['setJoinLinkEnabled'],
) {
  const joinLink = useTeamJoinLink();
  const enabled = !!joinLink.data?.enabled;
  const [unsaved, setUnsaved] = useState(false);
  const { showMessage } = useSnackBarStore();
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 600);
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

  const flip = (on: boolean) => {
    setUnsaved(false);
    setEnabled.mutate(on, { onError: () => setUnsaved(true) });
  };

  const square = enabled && (
    <Button
      variant={copied ? 'main' : 'secondary'}
      type='button'
      aria-label='copy link'
      className={cn(
        'flex size-[1.625rem] flex-none items-center justify-center p-0 max-md:size-10',
      )}
      onClick={() => void copy(current, 'not copied')}
    >
      <CopyIcon aria-hidden />
    </Button>
  );

  const head = (
    <>
      <DotsMenu
        title='people'
        toggles={[
          {
            label: 'link',
            on: setEnabled.isPending ? !!setEnabled.variables : enabled,
            busy: setEnabled.isPending,
            word: unsaved ? { text: 'not saved', bad: true } : undefined,
            onChange: flip,
          },
        ]}
        items={[
          {
            label: 'new link',
            onSelect: () => setAsking(true),
            disabled: !enabled || rotate.isPending,
          },
        ]}
      />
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
    </>
  );

  return { square, head };
}

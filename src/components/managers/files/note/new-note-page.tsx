import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { labelLibraryItems, moveLibraryItems } from 'components/managers/library/api/library';
import {
  colorLabelDelta,
  labelLibraryItemsRequest,
  type LibraryLabelDelta,
} from 'components/managers/library/api/types';
import { ItemMenu, type LabelTopic } from 'components/managers/library/browser/folders';
import { invalidateLibrary } from 'components/managers/library/hooks/useLibraryMutations';
import { ROUTES, SECTION } from 'constants/routes';
import { takeEarlyKeys } from 'lib/early-keys';
import { useFilesWritable } from 'lib/stores/files-mode';
import { useSnackBarStore } from 'lib/stores/store';
import { Button, ConfirmationModal, Input, Text } from 'ui';
import { byteLength, NOTE_MAX_BYTES, notesService } from '../api/notesService';
import { failureText } from '../api/rpc-error';
import { invalidateFileViews, useFileTopics } from '../hooks/useFiles';
import { NoteEditor, type NoteCaret, type NoteEditorHandle } from './note-editor';

/** The caret at the end of the text (the editor clamps it to the length). */
const END: NoteCaret = { start: Number.MAX_SAFE_INTEGER, end: Number.MAX_SAFE_INTEGER, scroll: 0 };

/** The name the save dialog offers: the first line of the text, without a heading mark. */
export function nameFromText(text: string): string {
  const first = text.split('\n').find((line) => line.trim()) ?? '';
  return first
    .replace(/^\s*#+\s*/, '')
    .trim()
    .slice(0, 60)
    .trim();
}

/**
 * `/files/new-note[?folder=N]` (owner quiz 05.12, variant a): the library's «+ → note» opens the
 * note editor at once, empty, with the library's «labels» in the header. Nothing exists on the
 * server until save; save without a name asks for one, prefilled from the first line. The note
 * is created with its text and tags in one call, then moved into the folder and coloured.
 */
export function NewNotePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const folderId = Math.max(0, Number(params.get('folder')) || 0);
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const { canWrite, resolved } = usePermissions();
  const writable = useFilesWritable(canWrite(SECTION.files));
  const phone = useMediaQuery(PHONE_QUERY);

  const [value, setValue] = useState('');
  const [name, setName] = useState('');
  const [wrapLines, setWrapLines] = useState(true);
  const [color, setColor] = useState('');
  const [tags, setTags] = useState<LabelTopic[]>([]);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const editorRef = useRef<NoteEditorHandle | null>(null);
  const tempId = useRef(0);

  const topicList = useFileTopics(false, true).data?.topics;
  const topics = useMemo<LabelTopic[]>(
    () =>
      (topicList ?? []).flatMap((t) =>
        (t.id ?? 0) !== 0
          ? [{ id: t.id ?? 0, name: t.name ?? '', filesCount: t.filesCount ?? 0 }]
          : [],
      ),
    [topicList],
  );

  const tooBig = byteLength(value) > NOTE_MAX_BYTES;
  const dirty = !!value.trim() || !!name.trim();
  const canSave = dirty && !tooBig && writable && !saving;

  // Keys typed while the page was loading land in the text, the caret after them.
  useEffect(() => {
    let caretTimer: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => {
      const early = takeEarlyKeys();
      if (!early) {
        editorRef.current?.focus();
        return;
      }
      setValue((v) => v + early);
      caretTimer = setTimeout(() => editorRef.current?.focus(END), 0);
    }, 0);
    return () => {
      clearTimeout(t);
      if (caretTimer) clearTimeout(caretTimer);
    };
  }, []);

  // Where the caret was when a dialog took the focus; «cancel» puts it back there.
  const caretRef = useRef<NoteCaret | null>(null);
  const keepCaret = () => {
    const at = editorRef.current?.caret();
    if (at) caretRef.current = at;
  };
  const restoreCaret = (e: Event) => {
    e.preventDefault();
    editorRef.current?.focus(caretRef.current);
  };

  const back = useCallback(() => {
    if (location.key !== 'default') navigate(-1);
    else navigate(ROUTES.files, { replace: true });
  }, [location.key, navigate]);

  const onLabels = (delta: LibraryLabelDelta) => {
    if (delta.setColor) setColor(delta.color ?? '');
    const add: LabelTopic[] = [];
    for (const id of delta.addTopicIds ?? []) {
      const topic = topics.find((t) => t.id === id);
      if (topic) add.push(topic);
    }
    for (const raw of delta.newTopics ?? []) {
      const typed = raw.trim();
      if (!typed) continue;
      const known = topics.find((t) => t.name.toLocaleLowerCase() === typed.toLocaleLowerCase());
      tempId.current -= 1;
      add.push(known ?? { id: tempId.current, name: typed });
    }
    const remove = new Set(delta.removeTopicIds ?? []);
    setTags((current) => {
      const next = current.filter((t) => !remove.has(t.id));
      for (const topic of add) {
        const lower = topic.name.toLocaleLowerCase();
        if (!next.some((t) => t.id === topic.id || t.name.toLocaleLowerCase() === lower)) {
          next.push(topic);
        }
      }
      return next;
    });
  };

  const create = async (fileName: string) => {
    if (!writable || saving) return;
    setSaving(true);
    let id = 0;
    try {
      const res = await notesService.createNote({
        fileName: fileName.trim(),
        topicIds: tags.filter((t) => t.id > 0).map((t) => t.id),
        newTopics: tags.filter((t) => t.id < 0).map((t) => t.name),
        content: value,
      });
      id = Number(res.file?.id ?? 0);
    } catch (e) {
      setSaving(false);
      showMessage(failureText(e, "couldn't create the note"), 'error');
      return;
    }
    // The note exists from here on: a failed folder or colour step must not invite a second
    // save (that would make a second note), so it is reported and the page still closes.
    try {
      if (id && folderId) await moveLibraryItems([{ source: 'file', id }], folderId);
      if (id && color) {
        await labelLibraryItems(
          labelLibraryItemsRequest([{ source: 'file', id }], [], colorLabelDelta(color)),
        );
      }
    } catch (e) {
      showMessage(failureText(e, 'note created, labels not set'), 'error');
    }
    invalidateFileViews(qc);
    void invalidateLibrary(qc);
    setSaving(false);
    setAsking(null);
    setConfirmLeave(false);
    back();
  };

  const save = () => {
    if (!canSave) return;
    if (name.trim()) void create(name);
    else {
      if (!confirmLeave) keepCaret();
      setAsking(nameFromText(value));
    }
  };

  const leave = () => {
    if (!dirty) return back();
    keepCaret();
    setConfirmLeave(true);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (asking !== null || confirmLeave) return;
      // «×» нет (владелец 18.12): Esc, как и клик мимо, только выводит из поля — страницы
      // чтения у новой заметки нет, набранное остаётся на месте до save.
      if (e.key === 'Escape' && !e.defaultPrevented) {
        const at = document.activeElement as HTMLElement | null;
        if (at?.closest('.ProseMirror')) at.blur();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [asking, confirmLeave, save]);

  if (resolved && !canWrite(SECTION.files)) {
    return <Text variant='label'>no access</Text>;
  }

  return (
    <div className='flex flex-col gap-gutter pb-gutter'>
      <div className='-mt-10 flex flex-col gap-gutter md:contents'>
        <NoteEditor
          handleRef={editorRef}
          name={name}
          onNameChange={setName}
          namePlaceholder='untitled.md'
          value={value}
          onChange={setValue}
          dirty={dirty}
          fresh
          saving={saving}
          savedLabel=''
          canSave={canSave}
          onSave={save}
          onLeaveEdit={leave}
          wrapLines={wrapLines}
          onWrapLinesChange={setWrapLines}
          sizeHint={tooBig ? 'too big to save' : undefined}
          extra={
            <ItemMenu
              bulk
              view='labels'
              buttonLabel='labels'
              buttonClassName={phone ? 'min-h-11 shrink-0' : undefined}
              disabled={!writable}
              actions={{ color, assignedTopics: tags, topics, onLabels }}
            />
          }
        />
      </div>

      <ConfirmationModal
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setAsking(null);
        }}
        onConfirm={() => {
          if (asking?.trim()) void create(asking);
        }}
        onCloseAutoFocus={restoreCaret}
        closeOnConfirm={false}
        title='name'
        confirmLabel={saving ? 'saving…' : 'save'}
        confirmDisabled={!asking?.trim() || saving}
        cancelLabel='cancel'
        width='sm'
      >
        <div className='relative'>
          <Input
            name='newNoteName'
            value={asking ?? ''}
            autoFocus
            className='pr-10'
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAsking(e.target.value)}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key !== 'Enter' || !asking?.trim() || saving) return;
              e.preventDefault();
              void create(asking);
            }}
            placeholder='untitled'
          />
          <Text
            size='micro'
            variant='label'
            component='span'
            className='pointer-events-none absolute inset-y-0 right-2 flex items-center'
          >
            .md
          </Text>
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        onConfirm={() => {}}
        onCloseAutoFocus={(e) => {
          if (asking === null) restoreCaret(e);
          else e.preventDefault();
        }}
        title='not saved'
        hideActions
        width='sm'
      >
        <div className='flex justify-end gap-1.5'>
          <Button size='sm' variant='secondary' onClick={() => setConfirmLeave(false)}>
            cancel
          </Button>
          <Button size='sm' variant='secondary' onClick={back}>
            discard
          </Button>
          <Button
            size='sm'
            variant='main'
            disabled={!canSave}
            onClick={() => {
              setConfirmLeave(false);
              save();
            }}
          >
            {saving ? 'saving…' : 'save'}
          </Button>
        </div>
      </ConfirmationModal>
    </div>
  );
}

export default NewNotePage;

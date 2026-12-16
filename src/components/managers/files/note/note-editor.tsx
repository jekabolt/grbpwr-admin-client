import { renderFileTile } from './file-refs';
import { useCallback, useImperativeHandle, useRef, useState, type RefObject } from 'react';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type MarkdownEditorMoreItem,
} from 'components/shared/markdown-editor/markdown-editor';
import { useSnackBarStore } from 'lib/stores/store';
import { useAiOn } from 'lib/workspace/use-workspace';
import { Button, ConfirmationModal, Input, Pill, Text, Toolbar, ToolbarSpacer } from 'ui';
import { AiPanel, useNoteAssistant, type AiRequest, type AiSuggestion } from './ai-panel';

/** Короче этого выделение помощнику не уходит: правит всю заметку. */
const MIN_SELECTION = 24;

/** Каретка в документе редактора (позиции ProseMirror) и прокрутка страницы. */
export interface NoteCaret {
  start: number;
  end: number;
  scroll: number;
}

export interface NoteEditorHandle {
  /** Поставить фокус, и — если позиция передана — вернуть каретку и прокрутку туда же. */
  focus: (at?: NoteCaret | null) => void;
  /**
   * Снимок каретки ПЕРЕД уходом из правки.
   *
   * Читается снаружи и заранее, а не в уборке эффекта: поле к тому моменту уже отсоединено, и
   * `selectionStart` брать не с чего. Без снимка Esc и обратный ⌘E ставили каретку в НАЧАЛО
   * заметки — замерено: правил сороковую строку из шестидесяти, вернулся в позицию 0.
   */
  caret: () => NoteCaret | null;
  /**
   * Забрал ли редактор нажатие Esc себе.
   *
   * Esc на этом экране означает «выйти из правки», но пока открыт блок помощника он означает
   * другое — «закрой помощника». Без этой уступки Esc поверх готового предложения выкидывал бы
   * из правки И выбрасывал предложение заодно, а поверх работающего запроса — оставлял бы его
   * висеть в никуда.
   */
  consumeEscape: () => boolean;
}

export function NoteEditor({
  handleRef,
  name,
  onNameChange,
  value,
  onChange,
  dirty,
  saving,
  savedLabel,
  canSave,
  onSave,
  onLeaveEdit,
  sizeHint,
  banners,
  extra,
  leaveLabel,
  fresh,
  namePlaceholder,
}: {
  handleRef?: RefObject<NoteEditorHandle | null>;
  name: string;
  onNameChange: (next: string) => void;
  value: string;
  onChange: (next: string) => void;
  dirty: boolean;
  saving: boolean;
  /** «saved at 13:40» — время последней удачной записи; пусто, если её ещё не было. */
  savedLabel: string;
  canSave: boolean;
  onSave: () => void;
  onLeaveEdit: () => void;
  /** Слова про потолок содержимого, когда он близко или превышен. */
  sizeHint?: string;
  /** Баннеры страницы (черновик, конфликт, различия) — между полосой и полем, а не поверх
   * текста: конфликт обязан стоять там, где на него смотрят, прежде чем нажать «save». */
  banners?: React.ReactNode;
  /** Перенос строк — у режима блоков на телефоне; визуальное поле переносит всегда. */
  wrapLines?: boolean;
  onWrapLinesChange?: (next: boolean) => void;
  /** Header controls before save (the new note's «labels»). */
  extra?: React.ReactNode;
  /** The leave button's word: «done» / «finish editing» by default, «×» on a new note. */
  leaveLabel?: string;
  /** A note that does not exist yet: no «saved» pill until something is typed. */
  fresh?: boolean;
  namePlaceholder?: string;
}) {
  const mdRef = useRef<MarkdownEditorHandle>(null);
  const { showMessage } = useSnackBarStore();
  const assistant = useNoteAssistant();
  const assistantOpen = assistant.state.kind !== 'idle';
  const phone = useMediaQuery(PHONE_QUERY);
  /** Набираемое имя в окне rename; `null` — окно закрыто. */
  const [renameDraft, setRenameDraft] = useState<string | null>(null);

  useImperativeHandle(
    handleRef,
    () => ({
      focus: (at) => {
        const ed = mdRef.current?.editor();
        if (!ed) return;
        if (!at) {
          ed.commands.focus();
          return;
        }
        // Позиция зажимается длиной ТЕКУЩЕГО документа: пока человек читал, заметку мог
        // перечитать фон и она могла стать короче.
        const max = ed.state.doc.content.size;
        ed.commands.focus(null, { scrollIntoView: false });
        ed.commands.setTextSelection({ from: Math.min(at.start, max), to: Math.min(at.end, max) });
        document.scrollingElement?.scrollTo({ top: at.scroll });
      },
      caret: () => {
        const ed = mdRef.current?.editor();
        if (!ed) return null;
        const { from, to } = ed.state.selection;
        return { start: from, end: to, scroll: document.scrollingElement?.scrollTop ?? 0 };
      },
      consumeEscape: () => {
        if (!assistantOpen) return false;
        assistant.dismiss();
        return true;
      },
    }),
    [assistant, assistantOpen],
  );

  /** Что уходит помощнику: выделение, если оно есть, иначе вся заметка. Это и есть тот
   * «select a piece of the text», который предлагает состояние `toolong`. */
  const buildRequest = useCallback((): AiRequest => {
    // Выделение в визуальном поле — это узлы, а не отрезок исходника. Отрезок находится по
    // разметке выделенного: единственное вхождение — вот он; иначе помощник правит всё.
    const sel = mdRef.current?.selectionMarkdown() ?? '';
    if (sel.length >= MIN_SELECTION) {
      const start = value.indexOf(sel);
      if (start >= 0 && value.indexOf(sel, start + 1) === -1) {
        return { text: sel, range: { start, end: start + sel.length } };
      }
    }
    return { text: value, range: null };
  }, [value]);

  const applySuggestion = useCallback(
    (s: AiSuggestion, edit: boolean) => {
      const previous = value;
      let next: string;

      if (!s.range) {
        // Пока помощник работал, человек мог дописывать — и предложение построено по ПРОШЛОЙ
        // версии буфера. Принять его тогда значит стереть эти дописанные строки, причём молча:
        // в колонке «how it is now» их нет, и заметить пропажу не по чему. Отказ обратим, потеря —
        // нет, поэтому здесь отказ.
        if (value !== s.before) {
          showMessage(
            'the text changed while the assistant was working — the suggestion is built on the previous version, ask again',
            'error',
          );
          return;
        }
        next = s.after;
      } else {
        // Буфер мог измениться, пока помощник работал. Вставлять по старым границам вслепую
        // нельзя: это разрезало бы текст посередине слова и выглядело бы как порча файла.
        const { start, end } = s.range;
        if (value.slice(start, end) === s.before) {
          next = value.slice(0, start) + s.after + value.slice(end);
        } else {
          const at = value.indexOf(s.before);
          if (at >= 0 && value.indexOf(s.before, at + 1) === -1) {
            next = value.slice(0, at) + s.after + value.slice(at + s.before.length);
          } else {
            showMessage(
              'the text changed while the assistant was working — there is nowhere to insert it',
              'error',
            );
            return;
          }
        }
      }

      onChange(next);
      // Панель НЕ закрывается: она и есть единственное место, где остался прежний текст. Пока
      // она на экране, принятое возвращается одной кнопкой — см. `applied` в `ai-panel.tsx`.
      assistant.applied(previous, next, s.scope);
      if (edit) mdRef.current?.focus();
    },
    [assistant, onChange, showMessage, value],
  );

  /** Возврат к тексту до принятия. Отказывает, если после принятия текст уже правили руками:
   * возврат обязан отменять СВОЁ действие, а не стирать набранное после него. */
  const revertSuggestion = useCallback(
    (previous: string, next: string) => {
      if (value !== next) {
        showMessage(
          'the text has already been edited since accepting — the revert would erase those edits, so it refuses',
          'error',
        );
        return;
      }
      onChange(previous);
      assistant.dismiss();
      mdRef.current?.focus();
    },
    [assistant, onChange, showMessage, value],
  );

  const working = assistant.state.kind === 'working';
  const aiOn = useAiOn();

  const tidy = () => assistant.run(buildRequest());
  const savePill =
    fresh && !dirty ? null : dirty ? (
      <Pill tone='attention'>not saved</Pill>
    ) : (
      <Pill tone='ok'>{savedLabel ? `saved${phone ? '' : ' at'} ${savedLabel}` : 'saved'}</Pill>
    );

  /** Телефон: rename и помощник уходят в «⋯» поля — в шапке им нет места. */
  const phoneMore: MarkdownEditorMoreItem[] = phone
    ? [
        { label: 'rename', run: () => setRenameDraft(name) },
        ...(aiOn && !working && value.trim() ? [{ label: 'tidy with ai', run: tidy }] : []),
      ]
    : [];

  return (
    <>
      {phone ? (
        // ОДНА СТРОКА: выход слева, что правится и в каком оно состоянии — по центру, запись
        // справа. Подсказок про ⌘ на телефоне нет: клавиш там нет.
        <Toolbar className='gap-2 px-1.5 py-1'>
          <Button
            size='sm'
            variant='underline'
            className='min-h-11 shrink-0'
            onClick={onLeaveEdit}
            aria-label={leaveLabel ? 'close' : undefined}
          >
            {leaveLabel ?? 'done'}
          </Button>
          <div className='flex min-w-0 flex-1 flex-col items-center gap-0.5'>
            <Text component='span' className='max-w-full truncate font-bold'>
              {name || namePlaceholder || 'note'}
            </Text>
            {savePill}
          </div>
          {extra}
          <Button
            size='sm'
            variant='main'
            className='min-h-11 shrink-0'
            onClick={onSave}
            disabled={!canSave || saving}
          >
            {saving ? 'saving…' : 'save'}
          </Button>
          {sizeHint && (
            <Text size='micro' variant='label' className='w-full'>
              {sizeHint}
            </Text>
          )}
        </Toolbar>
      ) : (
        <Toolbar>
          <label className='flex items-center gap-2'>
            <Text size='micro' variant='label' component='span' className='uppercase'>
              name
            </Text>
            <Input
              name='noteName'
              value={name}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => onNameChange(e.target.value)}
              placeholder={namePlaceholder}
              className='w-[280px]'
            />
          </label>

          {aiOn && (
            <Button
              size='sm'
              variant='secondary'
              onClick={tidy}
              disabled={working || !value.trim()}
            >
              {working ? 'the assistant is reading…' : 'tidy with ai'}
            </Button>
          )}

          <ToolbarSpacer />

          {savePill}
          {extra}
          <Button
            size='sm'
            variant='secondary'
            onClick={onLeaveEdit}
            aria-label={leaveLabel ? 'close' : undefined}
          >
            {leaveLabel ?? 'finish editing'}
          </Button>
          <Button size='sm' variant='main' onClick={onSave} disabled={!canSave || saving}>
            {saving ? 'saving…' : 'save ⌘s'}
          </Button>

          {sizeHint && (
            <div className='w-full'>
              <Text size='micro' variant='label'>
                {sizeHint}
              </Text>
            </div>
          )}
        </Toolbar>
      )}

      {banners}

      <AiPanel
        state={assistant.state}
        stale={
          assistant.state.kind === 'ready' && !assistant.state.suggestion.range
            ? value !== assistant.state.suggestion.before
            : false
        }
        onCancel={assistant.cancel}
        onDismiss={assistant.dismiss}
        onAccept={applySuggestion}
        onRevert={revertSuggestion}
        onRetry={(req) => assistant.run(req)}
      />

      {/* ОДИН ЭКРАН: правишь сразу отформатированный текст — без колонки показа рядом. */}
      <div data-note-document=''>
        <MarkdownEditor
          handleRef={mdRef}
          ariaLabel='note'
          value={value}
          onChange={onChange}
          library
          toolbar='always'
          renderFileTile={renderFileTile}
          more={phoneMore}
          className='min-h-[60vh] px-3 py-2.5 text-reading md:text-textBaseSize'
        />
      </div>

      <ConfirmationModal
        open={renameDraft !== null}
        onOpenChange={(open) => {
          if (!open) setRenameDraft(null);
        }}
        onConfirm={() => {
          if (renameDraft !== null) onNameChange(renameDraft);
        }}
        title='rename'
        confirmLabel='rename'
        confirmDisabled={!renameDraft?.trim()}
        width='sm'
      >
        <Input
          name='noteRename'
          value={renameDraft ?? ''}
          autoComplete='off'
          autoCapitalize='off'
          autoCorrect='off'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRenameDraft(e.target.value)}
        />
      </ConfirmationModal>
    </>
  );
}

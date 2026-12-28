import { renderFileTile } from './file-refs';
import { useImperativeHandle, useRef, useState, type RefObject } from 'react';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
} from 'components/shared/markdown-editor/markdown-editor';
import { Button, Glyph, Input, Pill, Text, Toolbar, ToolbarSpacer } from 'ui';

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
  /** Каретка на N-й знак текста (без разметки) — туда, где дважды щёлкнули в чтении. */
  focusAtText: (offset: number) => void;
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
  onBack,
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
  /** The leave button's word on a phone; «done» by default. */
  leaveLabel?: string;
  /** A note that does not exist yet: no «saved» pill until something is typed. */
  fresh?: boolean;
  namePlaceholder?: string;
  /** «back» слева — туда, откуда пришли (владелец 17.12); на телефоне заменяет «done». */
  onBack?: () => void;
}) {
  const mdRef = useRef<MarkdownEditorHandle>(null);
  const phone = useMediaQuery(PHONE_QUERY);
  /** Набираемое имя на месте названия (телефон); `null` — правки нет. */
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
      focusAtText: (offset) => {
        const ed = mdRef.current?.editor();
        if (!ed) return;
        // Знаки — по текстовым узлам, как в отрисованном чтении (`text-offset.ts`).
        let left = Math.max(0, offset);
        let at: number | null = null;
        ed.state.doc.descendants((node, pos) => {
          if (at !== null) return false;
          if (!node.isText) return true;
          const len = node.text?.length ?? 0;
          if (left <= len) at = pos + left;
          else left -= len;
          return false;
        });
        ed.chain()
          .focus()
          .setTextSelection(at ?? ed.state.doc.content.size)
          .scrollIntoView()
          .run();
      },
      caret: () => {
        const ed = mdRef.current?.editor();
        if (!ed) return null;
        const { from, to } = ed.state.selection;
        return { start: from, end: to, scroll: document.scrollingElement?.scrollTop ?? 0 };
      },
    }),
    [],
  );

  const savePill =
    fresh && !dirty ? null : dirty ? (
      <Pill tone='attention'>not saved</Pill>
    ) : (
      <Pill tone='ok'>{savedLabel ? `saved${phone ? '' : ' at'} ${savedLabel}` : 'saved'}</Pill>
    );

  const commitRename = () => {
    const next = renameDraft?.trim();
    if (next && next !== name) onNameChange(next);
    setRenameDraft(null);
  };

  return (
    <>
      {phone ? (
        // ОДНА СТРОКА: выход слева, что правится и в каком оно состоянии — по центру, запись
        // справа. Подсказок про ⌘ на телефоне нет: клавиш там нет.
        <Toolbar className='ui-command-strip gap-1 px-1.5 py-1.5'>
          <Button
            size='sm'
            variant='underline'
            className='min-h-11 shrink-0'
            onClick={onBack ?? onLeaveEdit}
            aria-label={leaveLabel && !onBack ? 'close' : undefined}
          >
            {onBack ? 'back' : leaveLabel ?? 'done'}
          </Button>
          {renameDraft !== null ? (
            // Rename как у названия задачи: правка на месте, ✓ × внутри поля (макет
            // Eh8Yy9ePxWcWArHYu8UdvW, вариант 2; владелец 18.12 — «⋯» в поле больше нет).
            <div className='flex min-w-0 flex-1 items-center gap-1 border border-textColor bg-bgColor pl-2'>
              <Input
                name='noteRename'
                aria-label='note name'
                autoFocus
                value={renameDraft}
                autoComplete='off'
                autoCapitalize='off'
                autoCorrect='off'
                className='min-w-0 flex-1 border-0 bg-transparent px-0 font-bold'
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setRenameDraft(e.target.value)
                }
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenameDraft(null);
                  }
                }}
              />
              {(
                [
                  ['save name', 'check', commitRename, !renameDraft.trim()],
                  ['cancel', 'close', () => setRenameDraft(null), false],
                ] as const
              ).map(([label, glyph, onClick, off]) => (
                <Button
                  key={glyph}
                  type='button'
                  variant='default'
                  aria-label={label}
                  disabled={off}
                  onClick={onClick}
                  className='flex min-h-11 w-9 shrink-0 items-center justify-center'
                >
                  <Glyph name={glyph} />
                </Button>
              ))}
            </div>
          ) : (
            <div className='flex min-w-0 flex-1 flex-col items-center gap-0.5'>
              <Button
                type='button'
                variant='default'
                aria-label='rename'
                onClick={() => setRenameDraft(name)}
                className='ui-menu-row max-w-full truncate font-bold'
              >
                {name || namePlaceholder || 'note'}
              </Button>
              {savePill}
            </div>
          )}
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
        <Toolbar className='[@media(pointer:coarse)]:[&>button]:min-h-11'>
          <label className='flex items-center gap-2'>
            <Text size='micro' variant='label' component='span' className='uppercase'>
              name
            </Text>
            <Input
              name='noteName'
              value={name}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => onNameChange(e.target.value)}
              placeholder={namePlaceholder}
              className='w-70 [@media(pointer:coarse)]:min-h-11'
            />
          </label>

          <ToolbarSpacer />

          {savePill}
          {extra}
          {/* Выход — клик мимо и Esc (владелец 17.12, новая заметка — 18.12), кнопки нет. */}
          {leaveLabel && (
            <Button size='sm' variant='secondary' onClick={onLeaveEdit} aria-label='close'>
              {leaveLabel}
            </Button>
          )}
          {/* «back» справа рядом с save (владелец 17.12). */}
          {onBack && (
            <Button size='sm' variant='underline' onClick={onBack}>
              back
            </Button>
          )}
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
          // Новая заметка (владелец 18.12): «×» нет, Esc только выводит из поля — страницы
          // чтения у неё нет, набранное остаётся до save. Здесь, а не на window: раскладка
          // ProseMirror забирает Esc себе; всплывашки упоминаний и ссылки получают его раньше.
          onKeyDown={
            fresh
              ? (e: KeyboardEvent) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  (e.target as HTMLElement | null)?.blur?.();
                }
              : undefined
          }
          className='min-h-[60vh] px-3 py-stack text-reading md:text-textBaseSize'
        />
      </div>
    </>
  );
}

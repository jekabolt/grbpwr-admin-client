import { LoadError } from 'components/shared/load-error';
import { clearSubmittedDraft, useSingleSubmit } from '../hooks/useSingleSubmit';
import { renderFileTile } from 'components/managers/files/note/file-refs';
import { MarkdownEditor } from 'components/shared/markdown-editor/markdown-editor';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { formatDistanceToNow } from 'date-fns';
import { cn } from 'lib/utility';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PersonAvatar, PersonLabel } from 'components/people/person';
import { Button, Close, ConfirmationModal, Section, SkeletonLine, Text } from 'ui';
import type { TaskComment, TaskMedia } from '../api/types';
import { useAddComment, useDeleteComment, useTaskComments } from '../hooks/useTasks';
import { stripTaskTokens } from '../utils/sheet-token';
import { TaskText, type MediaRef } from './task-text';

// tskComments v1 (kept) — a flat activity list + composer, now living in the detail's
// right rail. Token cleanup only; each comment leads with the author's Avatar.
//
// Тело комментария идёт через тот же `TaskText`, что и описание: «посмотри вот сюда» одинаково
// нужно и в описании, и в обсуждении, а сырые `[[media:…]]` в ленте выглядели бы поломкой.
//
// РЯДА «ВСТАВИТЬ ССЫЛКУ НА ВЛОЖЕНИЕ» ПОД ПОЛЕМ КОММЕНТАРИЯ НЕТ — по слову владельца: к
// комментарию медиа не выбирают. Ряд остаётся у описания (`description-editor.tsx`), а уже
// написанные ссылки в старых комментариях по-прежнему рисуются чипами.

/**
 * СВОЯ ЛИ ЭТО РЕПЛИКА — ПАРА, А НЕ ОДНО ИМЯ.
 *
 * `UNIQUE` на `admins.username` освобождает имя при удалении аккаунта: новый однофамилец совпал
 * бы по строке со ВСЕЙ перепиской прежнего. Поэтому нужна ещё и ЖИВАЯ ссылка на аккаунт —
 * `authorId > 0`. Ноль значит «спросить некого»: автора этих слов больше нет, и владельцем их
 * не становится никто.
 *
 * Отдельно от `canDeleteComment` потому, что у неё ДВА читателя с разными вопросами: кому
 * показать кнопку и КАК НАЗВАТЬ то, что человек собирается сделать. Супер-администратор кнопку
 * видит везде — но «удалить свою реплику» и «стереть чужие слова» это разные поступки, и
 * подтверждение обязано их различать.
 */
export function isOwnComment(c: TaskComment, currentUser: string | undefined): boolean {
  return !!currentUser && c.authorId > 0 && c.author === currentUser;
}

/**
 * МОЖНО ЛИ ПОКАЗАТЬ КНОПКУ УДАЛЕНИЯ — ЧИСТАЯ ФУНКЦИЯ, чтобы правило проверялось без браузера.
 *
 * ЗЕРКАЛИТ `mayEditTaskComment` (`internal/apisrv/admin/task.go`) ПОРЯДКОМ ВЕТОК: сперва полный
 * доступ, и только потом пара «имя ПРИ живой ссылке».
 *
 *     FullAccess()  →  true
 *     иначе         →  author == caller && author_id IS NOT NULL
 *
 * ЗДЕСЬ БЫЛО НАПИСАНО «это ровно то условие, которое проверяет сервер», И ЭТО БЫЛО НЕПРАВДОЙ:
 * ветки супер-администратора не было вовсе, то есть клиент реализовывал СТРОГОЕ ПОДМНОЖЕСТВО
 * серверного права. Стоило это ровно того, чего такие расхождения стоят всегда: единственным
 * человеком, которому интерфейс молча отказывал в разрешённом, оказался владелец панели — он же
 * единственный супер. Комментарий переписан по факту, а не по замыслу.
 *
 * ЭТО НЕ ЗАЩИТА, и расширение ветки её не ослабляет: право проверяет сервер тем же вторым
 * гейтом, что у комментариев к файлам (`tasks:write` мало — иначе журнал обсуждения стал бы
 * полем формы). Клиент решает ровно одно — не предлагать заведомо невозможного; ошибись он в
 * щедрую сторону, ответом будет отказ сервера, а строка вернётся откатом (`useDeleteComment`).
 */
export function canDeleteComment(
  c: TaskComment,
  currentUser: string | undefined,
  /**
   * Обязательный, а не «по умолчанию false»: у предиката два места вызова, и умолчание значило
   * бы, что забытый аргумент молча возвращает УЗКУЮ политику. Пусть места вызова перечисляет
   * компилятор, а не глаз.
   */
  isSuper: boolean,
): boolean {
  return isSuper || isOwnComment(c, currentUser);
}

/**
 * Пришли из «mentions» (`#comment-N`): прокрутить к реплике и подсветить её на пару секунд.
 * Ждёт, пока лента загрузится — до этого узла с таким id ещё нет.
 */
function useMentionFlash(loaded: number): number | null {
  const { hash } = useLocation();
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    const id = Number(/^#comment-(\d+)$/.exec(hash)?.[1] ?? 0);
    if (!id || !loaded) return;
    const el = document.getElementById(`comment-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(id);
    const t = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(t);
  }, [hash, loaded]);
  return flash;
}

export function TaskComments({
  taskId,
  media = [],
  onOpenMedia,
  className,
}: {
  taskId: number;
  className?: string;
  /** Вложения карточки — из них берутся номера чипов у ссылок, уже стоящих в тексте. */
  media?: TaskMedia[];
  onOpenMedia?: (ref: MediaRef) => void;
}) {
  const { account, isSuper } = usePermissions();
  const { data: comments = [], isLoading, isError, refetch } = useTaskComments(taskId);
  const add = useAddComment(taskId);
  const del = useDeleteComment(taskId);
  const [body, setBody] = useState('');
  const flash = useMentionFlash(comments.length);
  /** Какую реплику собираются стереть; `null` — никакую. Слова стирают с подтверждением. */
  const [pendingDelete, setPendingDelete] = useState<TaskComment | null>(null);
  /**
   * СВОЮ И ЧУЖУЮ РЕПЛИКУ НЕЛЬЗЯ СТИРАТЬ ОДНИМ И ТЕМ ЖЕ ЖЕСТОМ. Кнопка выглядит одинаково —
   * значит различать обязано подтверждение, и различать СЛОВАМИ, а не оттенком: «удалить свою»
   * и «стереть слова nina» — разные поступки, и второй нельзя совершить, не заметив.
   */
  const pendingIsMine = !!pendingDelete && isOwnComment(pendingDelete, account?.username);

  const submit = useSingleSubmit(async () => {
    const text = body.trim();
    // Enter не гаснет вместе с кнопкой: второе нажатие во время записи отправило бы дубль.
    if (!text || add.isPending) return;
    try {
      await add.mutateAsync(text);
      setBody(clearSubmittedDraft(body));
    } catch {
      /* snackbar shown by the mutation */
    }
  });

  return (
    <Section
      title={`comments${comments.length ? ` · ${comments.length}` : ''}`}
      action={
        comments.length > 10 ? (
          <Button
            size='sm'
            variant='underline'
            className='ui-menu-row [@media(pointer:coarse)]:min-h-11'
            onClick={() =>
              document
                .getElementById(`comment-${comments[comments.length - 1].id}`)
                ?.scrollIntoView({ block: 'center' })
            }
          >
            latest
          </Button>
        ) : undefined
      }
      className={className}
    >
      {/* Пусто — сразу поле «comment…», без строки-заглушки и без пустого блока над ним: отступ
          под чертой тот же, что у других блоков (владелец 18.12). */}
      {isError && !comments.length && <LoadError subject='comments' retry={refetch} />}
      {(isLoading || comments.length > 0) && (
        <div className='flex flex-col gap-2.5'>
          {isLoading ? (
            <>
              <SkeletonLine width='40%' />
              <SkeletonLine />
            </>
          ) : (
            comments.map((c) => (
              <div
                key={c.id}
                id={`comment-${c.id}`}
                className={cn(
                  'flex gap-2 border-b border-borderColor pb-2 transition-colors duration-700 last:border-b-0',
                  flash === c.id && 'bg-changed',
                )}
              >
                <PersonAvatar handle={c.author} />
                <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
                  <div className='flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1'>
                    <Text
                      size='micro'
                      component='span'
                      className='min-w-0 font-bold tracking-label [overflow-wrap:anywhere]'
                    >
                      <PersonLabel handle={c.author} className='max-w-full' />
                    </Text>
                    <Text size='nano' variant='label' component='span'>
                      {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}
                    </Text>
                  </div>
                  <TaskText text={c.body} media={media} onOpen={onOpenMedia} />
                </div>
                {canDeleteComment(c, account?.username, isSuper) && (
                  <Close
                    className='[@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1'
                    aria-label={`delete comment ${c.id}`}
                    disabled={del.isPending}
                    onClick={() => setPendingDelete(c)}
                  />
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ОДНА СТРОКА: поле и «send» рядом (detail v2). Enter отправляет, Shift+Enter — новая
          строка; поле растёт по содержимому, а не держит три пустые строки заранее. */}
      <div className='flex items-end gap-2'>
        <div className='min-w-0 flex-1'>
          <MarkdownEditor
            ariaLabel='new comment'
            placeholder='comment…'
            className='-my-px max-h-40 min-h-0 overflow-y-auto p-0 [&_.ProseMirror]:min-h-8 [&_.ProseMirror]:px-3 [&_.ProseMirror]:py-1.5 [@media(pointer:coarse)]:[&_.ProseMirror]:min-h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:[&_.ProseMirror]:py-[calc((var(--menu-row,2.75rem)-1.25rem)/2)]'
            value={body}
            onChange={setBody}
            renderToken={(line) => <TaskText text={line} media={media} onOpen={onOpenMedia} />}
            renderFileTile={renderFileTile}
            toolbar='none'
            onKeyDown={(e: KeyboardEvent) => {
              // Enter отправляет, Shift+Enter — новая строка. Набор через IME Enter'ом
              // подтверждает слово, а не отправляет реплику.
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </div>
        <Button
          type='button'
          variant='main'
          size='sm'
          className='shrink-0'
          loading={add.isPending}
          disabled={!body.trim()}
          onClick={submit}
        >
          send
        </Button>
      </div>

      {/* ПОДТВЕРЖДЕНИЕ, ПОТОМУ ЧТО ОТМЕНЫ НЕТ. Реплика стирается насовсем: `DeleteTaskComment` не
          мягкий, и вернуть набранное будет нечем. Тот же модал, что у удаления самой карточки. */}
      <ConfirmationModal
        open={!!pendingDelete}
        onOpenChange={(open) => !open && !del.isPending && setPendingDelete(null)}
        closeOnConfirm={false}
        confirmLoading={del.isPending}
        cancelDisabled={del.isPending}
        onConfirm={() => {
          if (pendingDelete && !del.isPending) {
            del.mutate(pendingDelete.id, { onSuccess: () => setPendingDelete(null) });
          }
        }}
        title={pendingIsMine ? 'delete comment?' : 'delete their comment?'}
        confirmLabel='delete'
        lowercase
        width='sm'
      >
        {pendingDelete && (
          <div className='flex flex-col gap-2 [overflow-wrap:anywhere]'>
            <Text variant='label' size='control'>
              <PersonLabel handle={pendingDelete.author} className='max-w-full' /> · #
              {pendingDelete.id}
            </Text>
            <Text className='max-h-40 overflow-y-auto whitespace-pre-wrap'>
              {stripTaskTokens(pendingDelete.body).trim() || 'Attachment'}
            </Text>
          </div>
        )}
      </ConfirmationModal>
    </Section>
  );
}

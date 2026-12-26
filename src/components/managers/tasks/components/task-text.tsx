import { cn } from 'lib/utility';
import { Fragment, useMemo } from 'react';
import { Chip, Text } from 'ui';
import { autolinkNodes } from 'components/shared/markdown/autolink';
import { FileRefTile } from 'components/managers/files/note/file-refs';
import { MarkdownView } from 'components/managers/files/note/markdown-view';
import { swapMentions, usePeopleDirectory } from 'components/people/directory';
import type { TaskMedia } from '../api/types';
import { SHEET_TOKEN_SOURCE } from '../utils/sheet-token';

/**
 * ССЫЛКА НА ВЛОЖЕНИЕ ЖИВЁТ В САМОМ ТЕКСТЕ.
 *
 * «На второй фотографии сверху» — это не ссылка, а описание пути к ней, и оно ломается от любой
 * перестановки. Токен адресует медиа ПО ID, а не по месту в списке: вложения можно менять местами
 * (стрелки в `media-attachments.tsx` для того и стоят), и позиционная ссылка сдвинула бы смысл
 * всех ссылок разом и молча.
 *
 * Хранение при этом не меняется: описание и тело комментария остаются одной строкой, токен — часть
 * этой строки. Ни нового поля на сервере, ни разметки в базе.
 *
 * ЧИТАЕМАЯ ФОРМА ЧИПА — ПОЗИЦИЯ, а не id: `▣ 2` значит «второе вложение ЭТОЙ карточки». Id в чипе
 * не показывается — он ничего не говорит глазу и не находится взглядом в ряду миниатюр.
 */

/**
 * `[[media:1234]]` и `[[media:1234#2]]` — второе с номером выноски на этом снимке.
 *
 * Форма с выноской понимается УЖЕ СЕЙЧАС, хотя самих выносок на вложениях ещё нет: разбор текста
 * и постановка указаний — разные половины работы, и текст, набранный после второй, обязан
 * читаться первой, а не показываться сырыми скобками.
 *
 * Источник, а не готовая регулярка: с флагом `g` у объекта есть `lastIndex`, и одна модульная
 * копия на все вызовы разбора отдавала бы разный результат в зависимости от того, кто разбирал
 * текст до неё.
 */
const MEDIA_REF_SOURCE = String.raw`\[\[media:(\d+)(?:#(\d+))?\]\]`;

export interface MediaRef {
  mediaId: number;
  /** Номер выноски на этом снимке; `undefined` — ссылка на кадр целиком. */
  note?: number;
}

type NoPart = { text?: undefined; ref?: undefined; sheet?: undefined; file?: undefined };
export type TaskTextPart =
  | (Omit<NoPart, 'text'> & { text: string; image?: undefined })
  | (Omit<NoPart, 'ref'> & { ref: MediaRef; image?: undefined })
  | (Omit<NoPart, 'sheet'> & { sheet: number; image?: undefined })
  | (Omit<NoPart, 'file'> & { file: { id: number; label: string }; image?: undefined })
  | (NoPart & { image: { label: string; src: string } });

/** Файл библиотеки `[имя](/files/N)` — плиткой, как в описании (не картинка `![…]`). */
const FILE_LINK_SOURCE = String.raw`(?<!!)\[([^\]]*)\]\(/files/(\d+)\)`;

/**
 * Картинка `![имя](/files/12)` или `![имя](https://…)` — сама картинка, как в описании, а не
 * строка текста (владелец 18.12: картинки по умолчанию — картинкой).
 */
const IMAGE_SOURCE = String.raw`!\[([^\]]*)\]\((/files/\d+|https?://[^\s)]+)\)`;

/** Единственное место, где токен собирается. Разбирает его `parseTaskText`. */
export function mediaRefToken(mediaId: number, note?: number): string {
  return note ? `[[media:${mediaId}#${note}]]` : `[[media:${mediaId}]]`;
}

/** Режет строку на куски текста и ссылки, сохраняя порядок и все пробелы между ними. */
export function parseTaskText(text: string): TaskTextPart[] {
  const re = new RegExp(
    `${MEDIA_REF_SOURCE}|${SHEET_TOKEN_SOURCE}|${FILE_LINK_SOURCE}|${IMAGE_SOURCE}`,
    'g',
  );
  const parts: TaskTextPart[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    if (m[7]) parts.push({ image: { label: m[6], src: m[7] } });
    else if (m[5]) parts.push({ file: { id: Number(m[5]), label: m[4] } });
    else if (m[3]) parts.push({ sheet: Number(m[3]) });
    else parts.push({ ref: { mediaId: Number(m[1]), note: m[2] ? Number(m[2]) : undefined } });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * МЁРТВАЯ ССЫЛКА НАЗЫВАЕТСЯ СЛОВОМ.
 *
 * Вложение открепили от карточки (или удалили вовсе) — ссылка на него осталась в тексте, потому
 * что текст никто не переписывал. Спрятать её значило бы стереть предложение из описания задним
 * числом: читатель не узнает, что здесь вообще что-то показывали, и будет искать смысл в
 * оставшемся куске фразы. Поэтому чип остаётся на месте, красный (в системе красный = сломано),
 * говорит словами, чем он стал, и не кликается.
 */
function MediaRefChip({
  refr,
  media,
  onOpen,
}: {
  refr: MediaRef;
  media: TaskMedia[];
  onOpen?: (ref: MediaRef) => void;
}) {
  const index = media.findIndex((m) => m.id === refr.mediaId);

  if (index < 0) {
    return (
      <Chip tone='error' title={`media #${refr.mediaId} is not attached to this task anymore`}>
        ▣ attachment removed
      </Chip>
    );
  }

  const label = `▣ ${index + 1}${refr.note ? ` · note ${refr.note}` : ''}`;
  return (
    <Chip
      title={`open attachment ${index + 1}`}
      onClick={onOpen ? () => onOpen(refr) : undefined}
      className='min-h-11 cursor-pointer align-baseline sm:[@media(pointer:fine)]:min-h-0'
    >
      {label}
    </Chip>
  );
}

/**
 * Описание задачи и тело комментария рисуются ОДНИМ компонентом: это один и тот же текст с одними
 * и теми же ссылками, и разойтись они могут только в сторону «в комментарии скобки, а в описании
 * чип».
 *
 * Переносы строк остаются переносами (`whitespace-pre-wrap`), разметки нет и не заводится —
 * `dangerouslySetInnerHTML` здесь означал бы, что любой, кто может написать комментарий, может
 * выполнить свой скрипт в чужой админке. Единственное, что текст получает сверх букв, — ссылки
 * в новую вкладку на голые адреса, тем же `autolinkNodes`, что у разметчика описания: иначе адрес
 * был бы ссылкой в описании и текстом в комментарии.
 */
export function TaskText({
  text,
  media,
  onOpen,
  className,
}: {
  text: string;
  /** Вложения ЭТОЙ карточки в их порядке — из него берётся номер в чипе. */
  media: TaskMedia[];
  /** Открыть вложение. Не задан — чипы рисуются, но не кликаются. */
  onOpen?: (ref: MediaRef) => void;
  className?: string;
}) {
  const parts = useMemo(() => parseTaskText(text), [text]);
  // mentions keep the handle in the text; they read as the person's current @username
  const { byHandle } = usePeopleDirectory();

  return (
    <Text
      size='micro'
      component='span'
      className={cn('whitespace-pre-wrap break-words', className)}
    >
      {parts.map((p, i) =>
        p.image ? (
          <MarkdownView key={i} source={`![${p.image.label}](${p.image.src})`} linksInNewTab />
        ) : p.file ? (
          <FileRefTile key={i} id={p.file.id} label={p.file.label} newTab />
        ) : p.sheet ? (
          // Таблица рисуется только в описании; в комментарии от токена остаётся слово.
          <Chip key={i}>table</Chip>
        ) : p.ref ? (
          <MediaRefChip key={i} refr={p.ref} media={media} onOpen={onOpen} />
        ) : (
          <Fragment key={i}>
            {autolinkNodes(swapMentions(p.text ?? '', byHandle), String(i))}
          </Fragment>
        ),
      )}
    </Text>
  );
}

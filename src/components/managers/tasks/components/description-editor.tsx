import { useContext } from 'react';
import { SheetEmbedsContext } from '../task-detail/file-view/sheet-context';
import { sheetToken } from '../utils/sheet-token';
import { renderFileTile } from 'components/managers/files/note/file-refs';
import { MarkdownEditor } from 'components/shared/markdown-editor/markdown-editor';
import type { TaskMedia } from '../api/types';
import { TaskDescriptionView } from './task-description';

/**
 * ПОЛЕ ОПИСАНИЯ ЗАДАЧИ — визуальный редактор (`shared/markdown-editor`), тот же, что у
 * комментариев и заметок. Правишь отформатированный текст, хранится markdown без потерь.
 *
 * Строки вложений и таблиц (`[[media:N]]`, `[[sheet:N]]`) — неделимые плашки, нарисованные тем же
 * показом, что и прочитанное описание. В «⋯» — heading, quote, code, table: file, media и preview
 * сняты (правка B3 доски), показ не нужен — поле уже показывает то, что увидят.
 */
export function DescriptionEditor({
  value,
  onChange,
  media,
  disabled,
  ariaLabel,
  placeholder = 'add details or acceptance criteria…',
  className,
  onKeyDown,
  autoFocus,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Вложения карточки — по ним плашки `[[media:N]]` рисуют снимок. */
  media?: TaskMedia[];
  /** Заморозка на время летящей записи. */
  disabled?: boolean;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  /** ⌘Enter и Esc — «готово» у хоста. */
  onKeyDown?: (e: KeyboardEvent) => void;
  /** Фокус при открытии: инлайн-правку открывают жестом по самому описанию. */
  autoFocus?: boolean;
}) {
  const sheets = useContext(SheetEmbedsContext);
  return (
    <MarkdownEditor
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      disabled={disabled}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onKeyDown={onKeyDown}
      renderFileTile={renderFileTile}
      // «⋯ → library»: файл или папка библиотеки в текст описания, как в заметке (владелец 17.12).
      library
      attachTable={
        sheets && !disabled
          ? async (id) => ((await sheets.attachFile(id)) ? sheetToken(id) : undefined)
          : undefined
      }
      className={className ?? 'max-h-[60vh] overflow-y-auto'}
      renderToken={(line) => <TaskDescriptionView text={line} media={media ?? []} />}
    />
  );
}

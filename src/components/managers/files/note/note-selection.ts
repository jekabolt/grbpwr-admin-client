export const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);

/**
 * Живое текстовое поле — то, у которого своя работа с клавишами.
 *
 * `input` НЕ РАВЕН «полю ввода текста»: флажок, радиокнопка, ползунок и выбор файла — это тоже
 * `input`, и своего «выделить всё» у них нет. Считая их полями, экран отдавал бы им ⌘A, то есть
 * возвращал бы выделение всей страницы при фокусе на флажке.
 */
const NON_TEXT_INPUT = new Set([
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
  'button',
  'submit',
  'reset',
  'image',
]);

export function isTextField(node: EventTarget | null): boolean {
  const el = node as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  if (tag === 'input')
    return !NON_TEXT_INPUT.has(((el as HTMLInputElement).type || 'text').toLowerCase());
  return el.isContentEditable === true;
}

// Keep native selection inside inputs. Elsewhere select the foreground layer or
// the document alone, including when a toolbar button has keyboard focus.
export function selectNoteText(e: KeyboardEvent) {
  if (
    e.defaultPrevented ||
    !(IS_MAC ? e.metaKey : e.ctrlKey) ||
    e.shiftKey ||
    e.altKey ||
    (e.code !== 'KeyA' && e.key.toLowerCase() !== 'a') ||
    isTextField(e.target)
  )
    return false;
  e.preventDefault();
  const layer = (e.target as HTMLElement | null)?.closest?.(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"]',
  );
  const doc = document.querySelector<HTMLElement>('[data-note-document]');
  const editor = doc?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]');
  const target = layer ?? doc;
  const selection = window.getSelection();
  if (!selection) return true;
  selection.removeAllRanges();
  if (!target) return true;
  if (target === doc && !editor) doc.setAttribute('data-copying', '');
  const previous = document.activeElement;
  const select = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  // Keep the range outside the editing host when possible. WebKit routes the
  // next typed character to an editable selection even after focus is restored.
  select(target);
  // Chromium skips editable descendants of a non-editable selection.
  if (!layer && editor && !selection.toString() && editor.textContent) select(editor);
  if (editor && document.activeElement === editor && previous !== editor) {
    if (previous instanceof HTMLElement && previous !== document.body)
      previous.focus({ preventScroll: true });
    else editor.blur();
  }
  return true;
}

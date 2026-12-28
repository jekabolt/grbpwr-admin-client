import { worldToScreen, type Camera } from '../model/camera';
import { shapeTextBox } from '../objects/shape';
import { along } from '../model/connectors';
import { useBlockCaret } from './use-block-caret';
import {
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Textarea } from 'ui';
import { MentionPopup } from 'components/shared/markdown-editor/mention';
import { fitText } from './text-fit';
import { useStickyMentions } from './use-sticky-mentions';
import { assignSections, type BoardObject } from '../model/objects';
import {
  adjustMarks,
  toggleMark,
  linkUrl,
  stickyPlaceholder,
  stickyStrip,
  textStyle,
  type TextMark,
} from '../model/text';
import type { useObjectDocument } from './use-object-document';

export function ObjectTextEditor({
  pan,
  camera,
  active,
  doc,
  quickCreate,
  changeSelected,
  close,
  next,
}: {
  pan: (dx: number, dy: number) => void;
  camera: Camera;
  active: BoardObject;
  doc: ReturnType<typeof useObjectDocument>;
  quickCreate: (object: BoardObject, sibling: boolean) => void;
  changeSelected: (change: Partial<BoardObject>) => void;
  close: () => void;
  next: (backward: boolean) => void;
}) {
  const sticky = active.kind === 'sticky';
  const mentions = useStickyMentions(sticky);
  const { field: inputRef, block } = useBlockCaret(sticky, pan);
  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [inputRef]);
  const label = active.kind === 'drawing' ? along(active).point : undefined;
  const shape = active.kind === 'shape' ? shapeTextBox(active) : undefined;
  const inset = shape?.x ?? (active.kind === 'comment' ? 9 : 8);
  const top = sticky ? stickyStrip(active) + inset : shape?.top ?? inset;
  const bottom = shape?.bottom ?? inset;
  const vertical = shape ? active.verticalAlignment ?? 'top' : 'middle';
  const style = {
    ...textStyle(active),
    ...shape?.style,
    color: active.textColor,
    textAlign: active.alignment ?? (label ? ('center' as const) : ('left' as const)),
  };
  const plain = active.kind === 'text';
  const plainPaste = useRef(false);
  const textGroup = useRef(Symbol());
  function updateText(text: string) {
    const rows = doc.current.current;
    const current = rows.find((o) => o.id === active.id);
    if (current?.text === text) return;
    if (!current && !plain) return;
    const item = current ?? active;
    const updated = fitText({ ...item, text, marks: adjustMarks(item.text, text, item.marks) });
    const next = current
      ? rows.map((o) => (o === current ? updated : o))
      : assignSections([...rows, updated], new Set([item.id]));
    doc.commit(next, textGroup.current, updated);
  }
  // Keep the empty field alive while the user is replacing text. Some canvas
  // gestures unmount it before blur. Fold removal into the same typing undo step.
  const { current, commit } = doc;
  useLayoutEffect(() => {
    if (!plain) return;
    const group = textGroup.current;
    return () => {
      const rows = current.current;
      if (rows.some((o) => o.id === active.id && o.text === ''))
        commit(
          rows.filter((o) => o.id !== active.id),
          group,
        );
    };
  }, [active.id, plain, current]);
  function finish() {
    doc.flushText();
    close();
  }
  function markText(
    item: BoardObject,
    kind: TextMark['kind'],
    from: number,
    to: number,
    url?: string,
  ) {
    const marks = toggleMark(item.marks ?? [], { kind, from, to, url });
    doc.commit(doc.current.current.map((o) => (o.id === item.id ? { ...o, marks } : o)));
  }
  const origin = worldToScreen(camera, active);
  const x = label ? label.x - active.x - 100 : inset;
  const y = label ? label.y - active.y - 20 : top;
  const w = active.width / 2,
    h = active.height / 2;
  return (
    <div
      className='absolute left-0 top-0 origin-top-left'
      style={{
        width: label
          ? 200
          : plain && active.autoWidth && !active.text
            ? 180
            : shape?.width ?? Math.max(1, active.width - 2 * inset),
        height: label
          ? 40
          : Math.max(
              shape ? 1 : 24,
              active.height - top - bottom - (sticky && !active.authorHidden ? 24 : 0),
            ),
        transform: `translate(${origin.x}px,${origin.y}px) scale(${camera.zoom}) translate(${w}px,${h}px) rotate(${active.rotation ?? 0}deg) translate(${x - w}px,${y - h}px)`,
      }}
    >
      <div
        className={`relative flex h-full overflow-hidden ${vertical === 'top' ? 'items-start' : vertical === 'bottom' ? 'items-end' : 'items-center'}`}
      >
        <Textarea
          ref={inputRef}
          rows={1}
          autoGrow={false}
          name='object-text'
          aria-label='Object text'
          placeholder={
            sticky ? stickyPlaceholder : label ? 'Add a label' : plain ? 'Type here' : undefined
          }
          value={active.text}
          style={style}
          className={`w-full min-h-0 resize-none border-0 p-0 text-reading ${active.kind === 'code' ? 'font-mono' : ''} placeholder:text-current/40 ${shape || label ? 'field-sizing-content h-auto max-h-full' : 'h-full'} ${label ? 'bg-bgColor' : 'bg-transparent'}`}
          onBlur={(e) => {
            if (
              e.relatedTarget instanceof HTMLInputElement &&
              ['text-size', 'text-link', 'board-hex', 'board-hue'].includes(e.relatedTarget.name)
            )
              return;
            finish();
          }}
          onSelect={(e) => mentions.refresh(e.currentTarget)}
          wrap={plain && active.autoWidth ? 'off' : 'soft'}
          aria-autocomplete={sticky ? 'list' : undefined}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
            const text = e.target.value;
            const field = e.currentTarget;
            mentions.refresh(field);
            updateText(text);
          }}
          onPaste={(e: React.ClipboardEvent<HTMLTextAreaElement>) => {
            if (plainPaste.current) {
              plainPaste.current = false;
              return;
            }
            const field = e.currentTarget,
              url = linkUrl(e.clipboardData.getData('text/plain'));
            if (url && field.selectionStart < field.selectionEnd) {
              e.preventDefault();
              markText(active, 'link', field.selectionStart, field.selectionEnd, url);
            }
          }}
          onKeyDown={(e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
            if (e.nativeEvent.isComposing || mentions.onKeyDown(e)) return;
            plainPaste.current = (e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyV';
            const mod = e.ctrlKey || e.metaKey,
              field = e.currentTarget;
            if (mod && e.altKey && !e.shiftKey && ['KeyL', 'KeyT', 'KeyR'].includes(e.code)) {
              e.preventDefault();
              changeSelected({
                alignment: e.code === 'KeyL' ? 'left' : e.code === 'KeyR' ? 'right' : 'center',
              });
              return;
            }
            const from = field.selectionStart,
              to = field.selectionEnd;
            if (mod && (e.code === 'KeyB' || (e.shiftKey && ['KeyX', 'KeyU'].includes(e.code)))) {
              e.preventDefault();
              const kind = e.code === 'KeyB' ? 'bold' : e.code === 'KeyX' ? 'strike' : 'link';
              const url = kind === 'link' ? linkUrl(window.prompt('Link URL') ?? '') : undefined;
              if (kind !== 'link' || url)
                markText(
                  active,
                  kind,
                  from === to ? 0 : from,
                  from === to ? active.text.length : to,
                  url,
                );
              return;
            }
            const start = field.value.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
            let end = field.value.indexOf('\n', to);
            if (end < 0) end = field.value.length;
            const lines = field.value.slice(start, end).split('\n');
            const list = mod && e.shiftKey && (e.code === 'Digit7' || e.code === 'Digit8');
            const indent = e.key === 'Tab' && lines.every((line) => /^\s*(?:•|\d+\.) /.test(line));
            if (list || indent) {
              e.preventDefault();
              const replace = lines
                .map((line, i) =>
                  indent
                    ? e.shiftKey
                      ? line.replace(/^ {1,2}/, '')
                      : '  ' + line
                    : line.replace(
                        /^(\s*)(?:• |\d+\. )?/,
                        (_, spaces: string) =>
                          spaces + (e.code === 'Digit8' ? '• ' : String(i + 1) + '. '),
                      ),
                )
                .join('\n');
              field.setRangeText(replace, start, end, 'end');
              field.dispatchEvent(new Event('input', { bubbles: true }));
              const text = field.value;
              updateText(text);
              return;
            }
            if (e.key === 'Tab') {
              e.preventDefault();
              next(e.shiftKey);
              return;
            }
            if ((active.kind === 'comment' || label) && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              field.blur();
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.currentTarget.blur();
              if (
                active.kind === 'sticky' ||
                active.kind === 'shape' ||
                active.kind === 'code' ||
                active.kind === 'mindmap'
              )
                quickCreate(active, e.shiftKey);
            }
          }}
        />
        {sticky && (
          <span
            hidden
            aria-hidden
            ref={block}
            data-block-caret=''
            className='pointer-events-none absolute w-[1ch] overflow-hidden whitespace-pre bg-textColor text-reading text-bgColor'
            style={{
              ...textStyle(active),
              backgroundColor: active.textColor,
            }}
          />
        )}
      </div>
      {mentions.ui && (
        <div onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
          <MentionPopup ui={mentions.ui} caret={block} />
        </div>
      )}
    </div>
  );
}

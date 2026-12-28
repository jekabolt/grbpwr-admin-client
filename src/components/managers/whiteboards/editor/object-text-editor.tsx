import { useRef, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Textarea } from 'ui';
import { MentionPopup } from 'components/shared/markdown-editor/mention';
import { fitSticky } from './text-fit';
import { useStickyMentions } from './use-sticky-mentions';
import type { BoardObject } from '../model/objects';
import { adjustMarks, toggleMark, linkUrl, textStyle, type TextMark } from '../model/text';
import type { useObjectDocument } from './use-object-document';

export function ObjectTextEditor({
  active,
  doc,
  quickCreate,
  changeSelected,
  close,
  next,
}: {
  active: BoardObject;
  doc: ReturnType<typeof useObjectDocument>;
  quickCreate: (object: BoardObject, sibling: boolean) => void;
  changeSelected: (change: Partial<BoardObject>) => void;
  close: () => void;
  next: (backward: boolean) => void;
}) {
  const mentions = useStickyMentions(active.kind === 'sticky');
  const plainPaste = useRef(false);
  const textGroup = useRef(Symbol());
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
  return (
    <foreignObject
      x={active.x + (active.kind === 'shape' ? active.width * 0.2 : 8)}
      y={active.y + 6}
      width={
        active.width * (active.kind === 'shape' ? 0.6 : 1) - (active.kind === 'shape' ? 0 : 16)
      }
      height={Math.max(28, active.height - 10)}
    >
      <Textarea
        autoFocus
        autoGrow={false}
        name='object-text'
        aria-label='Object text'
        value={active.text}
        style={{ ...textStyle(active), color: active.textColor, textAlign: active.alignment }}
        className='h-full min-h-0 resize-none border-0 bg-transparent p-0 text-reading'
        onBlur={close}
        onSelect={(e) => mentions.refresh(e.currentTarget)}
        aria-autocomplete={active.kind === 'sticky' ? 'list' : undefined}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
          const text = e.target.value;
          const field = e.currentTarget;
          mentions.refresh(field);
          doc.commit(
            doc.current.current.map((o) =>
              o.id === active.id
                ? fitSticky({ ...o, text, marks: adjustMarks(o.text, text, o.marks) })
                : o,
            ),
            textGroup.current,
          );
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
          if (mentions.onKeyDown(e)) return;
          plainPaste.current = (e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyV';
          const mod = e.ctrlKey || e.metaKey,
            field = e.currentTarget;
          if (mod && e.altKey && ['KeyL', 'KeyT', 'KeyR'].includes(e.code)) {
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
            doc.commit(
              doc.current.current.map((o) =>
                o.id === active.id
                  ? fitSticky({ ...o, text, marks: adjustMarks(o.text, text, o.marks) })
                  : o,
              ),
              textGroup.current,
            );
            return;
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            next(e.shiftKey);
            return;
          }
          if (active.kind === 'comment' && e.key === 'Enter' && !e.shiftKey) {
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
      {mentions.ui && (
        <div onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
          <MentionPopup ui={mentions.ui} />
        </div>
      )}
    </foreignObject>
  );
}

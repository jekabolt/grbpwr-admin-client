import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';
import { useLayoutEffect, useRef } from 'react';
import type { VoicePhase } from 'ui';

import { pendingVoiceMask, scramble } from 'lib/scramble-text';

// Decorations are view-only. A pending transcript never enters the document, clipboard,
// autosave or undo stack. After insertion the real words determine line breaks from frame one.
export function useVoicePreview() {
  const draw = useRef<(state: EditorState) => DecorationSet | null>(() => null);
  const inserted = useRef<{ from: number; to: number; doc: EditorState['doc'] } | null>(null);
  return { draw, inserted };
}

export function useVoiceAnimation(
  editor: Editor | null,
  phase: VoicePhase,
  preview: ReturnType<typeof useVoicePreview>,
) {
  const { draw, inserted } = preview;
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed || (phase !== 'transcribing' && phase !== 'done')) return;
    const range = inserted.current;
    inserted.current = null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const view = editor.view;
    const refresh = () => {
      if (!editor.isDestroyed) view.updateState(view.state);
    };
    const reset = () => {
      draw.current = () => null;
      refresh();
    };
    if (phase === 'transcribing') {
      const hint = document.createElement('span');
      hint.className = 'voice-wait';
      hint.setAttribute('aria-hidden', 'true');
      const tick = () => {
        hint.dataset.voiceMask = pendingVoiceMask();
      };
      tick();
      draw.current = ({ doc, selection }) =>
        DecorationSet.create(doc, [
          Decoration.widget(selection.from, hint, { side: 1, ignoreSelection: true }),
        ]);
      refresh();
      const id = window.setInterval(tick, 80);
      return () => {
        clearInterval(id);
        reset();
      };
    }

    if (!range || view.state.doc !== range.doc) return;
    const { doc, from, to } = range;
    const words: { at: number; text: string }[] = [];
    // Bound the number of spans on a long dictation. Everything beyond the reveal is readable.
    doc.nodesBetween(from, Math.min(to, from + 500), (node, pos) => {
      if (!node.isText || !node.text) return;
      const start = Math.max(from, pos);
      const text = node.text.slice(start - pos, Math.min(to, from + 500) - pos);
      for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
        if (match[0].length > 32) continue;
        words.push({ at: start + match.index, text: match[0] });
      }
    });
    let frame = 0;
    const tick = () => {
      const decorations = DecorationSet.create(
        doc,
        words.map(({ at, text }) =>
          Decoration.inline(at, at + text.length, {
            class: 'voice-reveal',
            'data-voice-mask': scramble(text, frame / 10),
          }),
        ),
      );
      draw.current = (state) => (state.doc === doc ? decorations : null);
      refresh();
    };
    tick();
    const id = window.setInterval(() => {
      if (++frame >= 10 || editor.isDestroyed || view.state.doc !== doc) {
        clearInterval(id);
        reset();
      } else tick();
    }, 40);
    return () => {
      clearInterval(id);
      reset();
    };
  }, [editor, phase, draw, inserted]);
}

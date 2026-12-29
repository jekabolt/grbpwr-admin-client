import { linkUrl, type TextMark } from '../model/text';

type Style = {
  styleID?: number;
  fontName?: { style?: string };
  textDecoration?: string;
  hyperlink?: { url?: string };
};
export type JamTextStyle = Style & {
  fontSize?: number;
  textAlignHorizontal?: string;
  textAlignVertical?: string;
  textData?: {
    characters?: string;
    lines?: { lineType?: string; indentationLevel?: number }[];
    /** One style per character; 0 and missing mean the object's own style. */
    characterStyleIDs?: number[];
    styleOverrideTable?: Style[];
  };
};

const BOLD = /bold|black|heavy/i;

/** The text with list markers written out, and the marks our board can show. */
export function readText(node: JamTextStyle): { text: string; marks?: TextMark[] } {
  const {
    characters = '',
    lines,
    characterStyleIDs = [],
    styleOverrideTable = [],
  } = node.textData ?? {};
  const styles = new Map(styleOverrideTable.map((s) => [s.styleID, s]));
  let text = '';
  const marks: TextMark[] = [];
  const open: Partial<Record<TextMark['kind'], TextMark>> = {};
  const put = (kind: TextMark['kind'], on: boolean, from: number, to: number, url?: string) => {
    const last = open[kind];
    if (!on) open[kind] = undefined;
    else if (last && last.to === from && last.url === url) last.to = to;
    else marks.push((open[kind] = { kind, from, to, ...(url && { url }) }));
  };
  let source = 0;
  let number = 0;
  characters.split('\n').forEach((line, i) => {
    const { lineType, indentationLevel = 0 } = lines?.[i] ?? {};
    number = lineType === 'ORDERED_LIST' ? number + 1 : 0;
    const marker =
      lineType === 'ORDERED_LIST' ? `${number}. ` : lineType === 'UNORDERED_LIST' ? '• ' : '';
    if (i) text += '\n';
    if (marker) text += '  '.repeat(Math.max(0, indentationLevel - 1)) + marker;
    const start = text.length;
    text += line;
    for (let c = 0; c < line.length; c++) {
      const own = styles.get(characterStyleIDs[source + c] ?? 0);
      const at = start + c;
      const url = linkUrl(own?.hyperlink?.url ?? node.hyperlink?.url ?? '');
      put('bold', BOLD.test(own?.fontName?.style ?? node.fontName?.style ?? ''), at, at + 1);
      put('strike', (own?.textDecoration ?? node.textDecoration) === 'STRIKETHROUGH', at, at + 1);
      put('link', !!url, at, at + 1, url);
    }
    source += line.length + 1;
  });
  return { text, ...(marks.length && { marks }) };
}

export function readAlignment(node: JamTextStyle) {
  const across = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' } as const;
  const down = { TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom' } as const;
  return {
    alignment: across[(node.textAlignHorizontal ?? 'LEFT') as keyof typeof across],
    verticalAlignment: down[(node.textAlignVertical ?? 'TOP') as keyof typeof down],
  };
}

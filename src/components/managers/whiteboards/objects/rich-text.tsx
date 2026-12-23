import { linkUrl, type TextMark } from '../model/text';
export function RichText({ text, marks = [] }: { text: string; marks?: TextMark[] }) {
  const stops = [...new Set([0, text.length, ...marks.flatMap((m) => [m.from, m.to])])].sort(
    (a, b) => a - b,
  );
  return stops.slice(0, -1).map((from, i) => {
    const active = marks.filter((m) => m.from <= from && m.to > from);
    const link = active.find((m) => m.kind === 'link')?.url;
    const style = {
      fontWeight: active.some((m) => m.kind === 'bold') ? 700 : undefined,
      textDecoration: active.some((m) => m.kind === 'strike') ? 'line-through' : undefined,
    };
    const part = text.slice(from, stops[i + 1]);
    return link && linkUrl(link) ? (
      <a
        key={from}
        href={linkUrl(link)}
        target='_blank'
        rel='noreferrer'
        className='pointer-events-auto underline'
        onPointerDown={(e) => e.stopPropagation()}
        style={style}
      >
        {part}
      </a>
    ) : (
      <span key={from} style={style}>
        {part}
      </span>
    );
  });
}

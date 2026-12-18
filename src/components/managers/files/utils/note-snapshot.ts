/**
 * The start of a note, as a tile draws it: a heading, the first picture, the text.
 *
 * Built from `contentExcerpt` (the server's first ~500 characters, flattened to one line),
 * so every note already uploaded has one with no rebuild. The markdown is reduced, not
 * rendered: markers go, links keep their words, pictures leave the text.
 */
export type NoteSnapshot = { heading: string; image: string; body: string };

const IMAGE_EXT = /\.(webp|png|jpe?g|gif|avif)(\?|#|$)/i;
// `![alt](url)` and `[word](url)` — a link to a picture counts as one: notes made in the
// editor attach photos as plain links.
const LINK = /(!?)\[([^\]]*)\]\(([^)\s]+)\)/g;

function plain(s: string): string {
  return s
    .replace(/\*\*|__|\*|`|~~/g, '')
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function noteSnapshot(excerpt: string): NoteSnapshot {
  let image = '';
  const text = excerpt.replace(LINK, (_m, bang: string, word: string, url: string) => {
    const picture = bang === '!' || IMAGE_EXT.test(url);
    if (picture) {
      if (!image && /^https:\/\//.test(url)) image = url;
      return ' ';
    }
    return word;
  });

  const src = text.trim();
  // A leading `**x**` is the note's title. `# x` is not split: the excerpt is one line, and
  // where such a heading ends is a guess.
  const head = /^\*\*([^*]{1,80})\*\*/.exec(src);
  if (head) {
    return { heading: plain(head[1]), image, body: plain(src.slice(head[0].length)) };
  }
  return { heading: '', image, body: plain(src) };
}

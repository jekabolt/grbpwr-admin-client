// Board key (task ticker prefix) as the server derives it (store/task/ticker.go): the first three
// letters of the first word plus the first letter of each next word, at most 5, Cyrillic
// transliterated; made unique with 2, 3, … Kept in step with the server so the field shows the key
// the board will get.

const CYRILLIC_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ґ: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  є: 'ye',
  ж: 'zh',
  з: 'z',
  и: 'i',
  і: 'i',
  ї: 'yi',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

export const BOARD_TICKER_MAX = 8;
const TICKER_RE = /^[A-Z][A-Z0-9]{0,7}$/;

export function isBoardTicker(t: string): boolean {
  return TICKER_RE.test(t);
}

function tickerWords(name: string): string[] {
  let out = '';
  for (const r of name.toLowerCase()) {
    if (r in CYRILLIC_LATIN) {
      out += CYRILLIC_LATIN[r];
      continue;
    }
    const base = r.normalize('NFD').replace(/[^a-z0-9]/g, '');
    out += base || ' ';
  }
  return out.split(/\s+/).filter(Boolean);
}

function baseBoardTicker(name: string): string {
  const words = tickerWords(name);
  if (!words.length) return 'BRD';
  let t = words[0].slice(0, 3);
  for (const w of words.slice(1)) {
    if (t.length >= 5) break;
    t += w[0];
  }
  t = t.toUpperCase();
  if (t[0] < 'A' || t[0] > 'Z') t = 'B' + t;
  return t.slice(0, BOARD_TICKER_MAX);
}

/** The key a new board named `name` gets; `taken` holds the other boards' keys, upper-case. */
export function deriveBoardTicker(name: string, taken: Set<string>): string {
  const base = baseBoardTicker(name);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = String(n);
    const stem = base.slice(0, BOARD_TICKER_MAX - suffix.length);
    if (!taken.has(stem + suffix)) return stem + suffix;
  }
}

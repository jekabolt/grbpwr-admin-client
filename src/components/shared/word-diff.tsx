import { Text } from 'ui';

// Разница по словам: добавленное зелёным подчёркнутым, удалённое красным зачёркнутым. Общая для
// истории описания задачи и черновика заметки (владелец 16.12 / 17.12).

export type DiffPart = { kind: 'same' | 'ins' | 'del'; text: string };

/** LCS по словам и пробелам между ними. Длинный текст — без поиска общего: весь старый удалён,
 * весь новый добавлен (квадрат по памяти дальше не терпим). */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const n = a.length;
  const m = b.length;
  if (n * m > 4_000_000) {
    return [
      { kind: 'del', text: before },
      { kind: 'ins', text: after },
    ];
  }
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) push('same', a[i++]), j++;
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) push('del', a[i++]);
    else push('ins', b[j++]);
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('ins', b[j++]);
  return out;
}

/** `quiet` — для заметки (владелец 17.12, «вырвиглазно»): добавленное чёрным с тонкой зелёной
 * чертой, пропавшее серым зачёркнутым. */
export function WordDiffText({ parts, quiet }: { parts: DiffPart[]; quiet?: boolean }) {
  return (
    <Text component='p' className='whitespace-pre-wrap break-words'>
      {parts.map((p, k) =>
        p.kind === 'ins' ? (
          <ins
            key={k}
            className={
              quiet
                ? 'underline decoration-success underline-offset-2'
                : 'text-success underline underline-offset-2'
            }
          >
            {p.text}
          </ins>
        ) : p.kind === 'del' ? (
          <del
            key={k}
            className={quiet ? 'text-labelColor line-through' : 'text-error line-through'}
          >
            {p.text}
          </del>
        ) : (
          <span key={k}>{p.text}</span>
        ),
      )}
    </Text>
  );
}

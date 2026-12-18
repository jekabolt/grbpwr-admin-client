import type { ChainSet, LineClass, PathRange, Sheet } from '../../types';

type Review = NonNullable<ChainSet['fragmentReview']>;
const sizeOf = (row: LineClass) => (row.role === 'size' ? row.sizeLabel : null);

/** Capture row intent before merging equal labels. IDs here refer only to this chains build. */
export function fragmentRowReview(
  original: LineClass[],
  split: LineClass[],
  edited: LineClass[],
  confirmed: readonly string[],
  geometry?: { chains: ChainSet['chains']; paths: Sheet['paths'] },
): Review {
  const rows: Review['rows'] = [];
  const targets = new Map<string, { source: string; file?: string; labels: Set<string | null> }>();
  const filesByPath = new Map(geometry?.paths.map((p) => [p.id, p.src.file]));
  const chainsById = new Map(geometry?.chains.map((c) => [c.id, c]));
  for (const prior of original) {
    const source = sizeOf(prior);
    const parts = split.filter(
      (row) =>
        row.id === prior.id || row.sig?.startsWith((prior.sig ?? '#' + prior.id) + '/split-'),
    );
    for (const part of parts) {
      const row = edited.find((next) => next.id === part.id)!;
      const label = sizeOf(row);
      if (source) {
        const files = geometry
          ? new Set(
              part.chains.flatMap((id) =>
                (chainsById.get(id)?.ranges ?? []).flatMap((r) => filesByPath.get(r.path) ?? []),
              ),
            )
          : [undefined];
        for (const file of files) {
          const key = JSON.stringify([file, source]);
          const target = targets.get(key) ?? { source, file, labels: new Set<string | null>() };
          // Changing the role of this row only answers for its own ink.
          target.labels.add(row.role === 'size' ? label : source);
          targets.set(key, target);
        }
      }
      if (row !== part || parts.length > 1 || confirmed.includes(row.sig ?? '#' + row.id))
        rows.push({
          chains: part.chains,
          label,
          ...(row.role === 'common' ? { shared: true } : {}),
        });
    }
  }
  return {
    rows,
    bindings: [...targets.values()].flatMap(({ source, file, labels }) =>
      labels.size === 1 && labels.has(source) ? [] : [{ source, file, labels: [...labels] }],
    ),
  };
}

/** Resolve one original edge against freshly rebuilt ranges. A per-line answer precedes a row answer.
 * Conflicting answers on different carriers of the same edge only authorize their intersection. */
export function fragmentReview(set: ChainSet) {
  type Scope = PathRange & { labels: string[] };
  const rows = new Map<number, Scope[]>(),
    lines = new Map<number, Scope[]>();
  const chains = new Map(set.chains.map((c) => [c.id, c]));
  const sharedChains = new Set<number>();
  const sizeLabels = [...new Set(set.classes.flatMap((c) => sizeOf(c) ?? []))];
  const ranges = (map: Map<number, Scope[]>, ids: number[], labels: string[]) => {
    for (const id of ids)
      for (const range of chains.get(id)?.ranges ?? []) {
        const list = map.get(range.path) ?? [];
        list.push({ ...range, labels });
        map.set(range.path, list);
      }
  };
  for (const row of set.fragmentReview?.rows ?? []) {
    if (row.shared) for (const id of row.chains) sharedChains.add(id);
    ranges(rows, row.chains, row.shared ? sizeLabels : row.label ? [row.label] : []);
  }
  for (const a of set.assigned ?? []) {
    const labels = a.classes.flatMap((id) => {
      const row = set.classes.find((c) => c.id === id);
      if (row?.role === 'common') {
        sharedChains.add(a.chain);
        return sizeLabels;
      }
      return row ? sizeOf(row) ?? [] : [];
    });
    ranges(lines, [a.chain], labels);
  }
  const bindings = new Map(
    set.fragmentReview?.bindings.map((b) => [JSON.stringify([b.file, b.source]), b.labels]),
  );
  function bindingFor(source: string, file?: string) {
    if (!bindings.size) return;
    return (
      bindings.get(JSON.stringify([file, source])) ??
      bindings.get(JSON.stringify([undefined, source]))
    );
  }
  function decision(path: number, edge: number) {
    for (const map of [lines, rows]) {
      const matched = map.get(path)?.filter((r) => edge >= r.from && edge < r.to);
      if (matched?.length)
        return matched[0].labels.filter((l) => matched.every((r) => r.labels.includes(l)));
    }
  }
  return {
    sharedChains,
    touched: (path: number) => lines.has(path) || rows.has(path),
    decision,
    hasBinding: (label: string, file: string) => !!bindingFor(label, file),
    targets(path: number, edge: number, source: string, file?: string): (string | null)[] {
      const binding = bindingFor(source, file);
      const manual = decision(path, edge);
      if (manual) return manual;
      return binding ? (binding.length === 1 ? binding : []) : [source];
    },
  };
}

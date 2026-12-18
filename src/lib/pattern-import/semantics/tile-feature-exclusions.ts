import type { IRPath, Sheet } from '../types';
import { CLEAN } from '../clean/detect';
import { bboxOf } from './geom';

/** An outlined numeral can have several rings in a single paint operation (e.g. 8).
 * Compare the drawing up to translation, retaining the relative placement of its holes. */
function glyphKey(paths: IRPath[]): string {
  const box = bboxOf(paths.flatMap((p) => p.pts));
  return paths
    .map((p) =>
      p.pts
        .map((q) =>
          [Math.round((q.x - box.minX) * 10), Math.round((q.y - box.minY) * 10)].join(','),
        )
        .join(' '),
    )
    .join('|');
}

/** Prove a page label by reading repeated glyphs back as the successive tile numbers.
 * No individual loop, font, or absolute position identifies a number by itself. */
export function tileFeatureExclusions(sheet: Sheet): Set<number> {
  const result = new Set<number>();
  if (!sheet.poses?.length || sheet.poses.length < 3 || !sheet.paths?.length) return result;
  const poses = new Map(sheet.poses.map((p) => [p.file + ':' + p.page, p]));
  const forms = new Map<string, IRPath[]>();
  for (const path of sheet.paths) {
    const clip = sheet.styles?.[path.style]?.clip;
    if (!clip?.startsWith('f')) continue;
    const key = [path.src.file, path.src.page, clip].join('|');
    const paths = forms.get(key);
    if (paths) paths.push(path);
    else forms.set(key, [path]);
  }
  type Label = { page: number; keys: string[]; paths: IRPath[] };
  const byBand = new Map<string, { file: string; labels: Label[] }>();
  const pagesByFile = new Map<string, number[]>();
  for (const pose of sheet.poses) {
    const pages = pagesByFile.get(pose.file);
    if (pages) pages.push(pose.page);
    else pagesByFile.set(pose.file, [pose.page]);
  }
  const cornerLines = new Map<string, { file: string; pages: Set<number>; paths: number[] }>();

  for (const paths of forms.values()) {
    const first = paths[0],
      pose = poses.get(first.src.file + ':' + first.src.page);
    if (!pose) continue;
    const clip = sheet.styles[first.style].clip!;
    const b = clip
      .slice(clip.indexOf(':') + 1)
      .split(',')
      .map(Number);
    const { a, b: ay, c, d, e, f } = pose.toSheet;
    const px = [0, a * pose.widthMm, c * pose.heightMm, a * pose.widthMm + c * pose.heightMm];
    const py = [0, ay * pose.widthMm, d * pose.heightMm, ay * pose.widthMm + d * pose.heightMm];
    const edge = Math.min(
      Math.abs(b[0] - e - Math.min(...px)),
      Math.abs(b[1] - f - Math.min(...py)),
      Math.abs(b[2] - e - Math.max(...px)),
      Math.abs(b[3] - f - Math.max(...py)),
    );
    if (
      b.length !== 4 ||
      !b.every(Number.isFinite) ||
      edge > CLEAN.markMarginMm ||
      b[2] - b[0] > CLEAN.textMaxHeightMm ||
      b[3] - b[1] > CLEAN.textMaxHeightMm
    )
      continue;
    const left = e + Math.min(...px),
      bottom = f + Math.min(...py);
    const width = Math.max(...px) - Math.min(...px),
      height = Math.max(...py) - Math.min(...py);
    const vx = Math.abs(b[0] - left) < Math.abs(b[2] - left - width) ? left : left + width;
    const hy =
      Math.abs(b[1] - bottom) < Math.abs(b[3] - bottom - height) ? bottom : bottom + height;
    if (
      Math.min(Math.abs(b[0] - vx), Math.abs(b[2] - vx)) <= CLEAN.repeatTolMm &&
      Math.min(Math.abs(b[1] - hy), Math.abs(b[3] - hy)) <= CLEAN.repeatTolMm
    ) {
      for (const path of paths) {
        if (path.closed || path.pts.length !== 2) continue;
        if (
          !path.pts.every((p) => Math.abs(p.x - vx) <= CLEAN.guardTouchMm) &&
          !path.pts.every((p) => Math.abs(p.y - hy) <= CLEAN.guardTouchMm)
        )
          continue;
        const key = JSON.stringify([
          pose.file,
          ...path.pts
            .map((p) => [Math.round(p.x - left), Math.round(p.y - bottom)].join(','))
            .sort(),
        ]);
        const mark = cornerLines.get(key) ?? {
          file: pose.file,
          pages: new Set<number>(),
          paths: [],
        };
        mark.pages.add(pose.page);
        mark.paths.push(path.id);
        cornerLines.set(key, mark);
      }
    }
    if (paths.some((p) => !p.closed || p.pts.length < 3)) continue;
    const ops = new Map<number, IRPath[]>();
    for (const p of paths) {
      const rings = ops.get(p.src.op);
      if (rings) rings.push(p);
      else ops.set(p.src.op, [p]);
    }
    const keys = [...ops.entries()].sort(([i], [j]) => i - j).map(([, rings]) => glyphKey(rings));
    const label = { page: pose.page, keys, paths };
    const bandKey = JSON.stringify([
      pose.file,
      Math.round((((b[0] + b[2]) / 2 - left) / width) * 4),
      Math.round((((b[1] + b[3]) / 2 - bottom) / height) * 4),
    ]);
    const band = byBand.get(bandKey);
    if (band) band.labels.push(label);
    else byBand.set(bandKey, { file: pose.file, labels: [label] });
  }
  for (const mark of cornerLines.values()) {
    if (
      mark.pages.size >= CLEAN.repeatMinPages &&
      mark.pages.size >= pagesByFile.get(mark.file)!.length * CLEAN.markTileShare
    )
      for (const id of mark.paths) result.add(id);
  }
  for (const { file, labels } of byBand.values()) {
    const start = Math.min(...pagesByFile.get(file)!);
    for (const offset of new Set([0, 1, 1 - start])) {
      const votes = new Map<string, { digit: string; pages: Set<number>; conflict: boolean }>();
      for (const { page, keys } of labels) {
        const number = String(page + offset);
        if (number.length !== keys.length || number.startsWith('-')) continue;
        keys.forEach((key, i) => {
          const v = votes.get(key);
          if (!v) votes.set(key, { digit: number[i], pages: new Set([page]), conflict: false });
          else {
            v.conflict ||= v.digit !== number[i];
            v.pages.add(page);
          }
        });
      }
      const matches = labels.filter(({ page, keys }) => {
        const decoded = keys
          .map((k) => {
            const v = votes.get(k);
            return v && !v.conflict && v.pages.size >= 2 ? v.digit : '?';
          })
          .join('');
        return decoded === String(page + offset);
      });
      // Repeated identical symbols in a margin are insufficient: there must be a sequence.
      if (new Set(matches.map((m) => m.page)).size < 3 || !matches.some((m) => m.keys.length > 1))
        continue;
      for (const m of matches) for (const p of m.paths) result.add(p.id);
    }
  }
  return result;
}

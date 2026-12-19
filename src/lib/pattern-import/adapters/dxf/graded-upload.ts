// Owner decision 19.12: an UPLOAD is a plain single-size DXF, or a base DXF + its RUL (two files
// or one zip; the sizes come from the RUL). A DXF that holds several sizes itself (the graded
// "all sizes in one" export) and a drop of several DXFs (one per size) are refused with
// `graded-dxf`, before the geometry is read.
//
// Only the upload entries call this (the session opened with `upload`, the patterns slot). Stored
// sheets — viewer, nesting, sheet thumbnails, piece matcher, export, saved-row reprocess, fusing
// regenerate — keep reading graded DXFs as before.
//
// The sizes are read the way `segmentDxf` reads them, on the raw drawing: per top-level INSERT the
// SIZE label of its block (TEXT / MTEXT, nested inserts, the INSERT's ATTRIBs; `chooseDxfSizeLabel`
// picks among several), else the size tail of the block name (`sizeTailsByName`). A drawing
// without block inserts counts its loose SIZE labels. A CLO base DXF names every block with the
// base size (`BP_R_XS`, `PCK_R_#_1_XS`): one size, read.

import { AUTHORED_TEXT_LAYER } from '../../manifest/authored-text';
import { UnsupportedFormat } from '../sniff/errors';
import { buildAst, rawStr, str, type RawDxf, type RawEntity } from './ast';
import { bareSize, chooseDxfSizeLabel, sizeTailsByName } from './segment';
import { loadDxf } from './tags';
import { decodeLabel, decodeMText, decodeTextValue, isPointNumber } from './text';

/** As deep as the reader expands nested inserts (extract.ts MAX_DEPTH). */
const MAX_DEPTH = 16;
/** Sizes named in the refusal detail. */
const SHOWN = 8;

type SizeLabel = { value: string; layer: string | null; tagged: boolean };

function linesOf(e: RawEntity): string[] {
  if (e.type === 'MTEXT') {
    const chunks = e.tags.filter((t) => t.code === 3).map((t) => t.value);
    return decodeMText(chunks.join('') + (rawStr(e.tags, 1) ?? '')).split('\n');
  }
  return decodeTextValue(rawStr(e.tags, 1) ?? '').split('\n');
}

function addLines(lines: string[], layer: string, tagged: boolean, out: SizeLabel[]) {
  if (layer === AUTHORED_TEXT_LAYER) return;
  for (const line of lines) {
    if (isPointNumber(line)) continue;
    const l = decodeLabel(line);
    if (l?.key === 'size') out.push({ value: l.value, layer, tagged });
  }
}

/** The INSERT's own ATTRIBs: `TAG: value`, placed in the space of the INSERT's parent. */
function addAttribs(insert: RawEntity, layer0: string | null, out: SizeLabel[]) {
  for (const c of insert.children) {
    const tag = str(c.tags, 2);
    if (!tag) continue;
    const layer = c.layer === '0' && layer0 != null ? layer0 : c.layer;
    addLines([`${tag}: ${decodeTextValue(rawStr(c.tags, 1) ?? '')}`], layer, true, out);
  }
}

/** The SIZE labels a block draws, through its nested inserts (an ATTDEF is a template: skipped). */
function addBlock(
  raw: RawDxf,
  name: string,
  layer0: string,
  depth: number,
  stack: Set<string>,
  out: SizeLabel[],
) {
  const block = raw.blocks.get(name);
  if (!block || block.flags & 4 || depth > MAX_DEPTH || stack.has(name)) return;
  stack.add(name);
  for (const e of block.entities) {
    if (e.paper) continue;
    const layer = e.layer === '0' ? layer0 : e.layer;
    if (e.type === 'INSERT') {
      addBlock(raw, str(e.tags, 2) ?? '', layer, depth + 1, stack, out);
      addAttribs(e, layer0, out);
    } else if (e.type === 'TEXT' || e.type === 'MTEXT') addLines(linesOf(e), layer, false, out);
  }
  stack.delete(name);
}

/** The distinct sizes the drawing holds, in file order (bare tokens, `<S>` → `S`). */
export function dxfUploadSizes(raw: RawDxf): string[] {
  const pieces: { block: string; label: string | null }[] = [];
  const loose: SizeLabel[] = [];
  for (const e of raw.entities) {
    if (e.paper) continue;
    if (e.type === 'INSERT') {
      const name = str(e.tags, 2) ?? '';
      const block = raw.blocks.get(name);
      if (!block || block.flags & 4) continue;
      const labels: SizeLabel[] = [];
      addBlock(raw, name, e.layer, 1, new Set(), labels);
      addAttribs(e, null, labels);
      pieces.push({ block: name, label: chooseDxfSizeLabel(labels) });
    } else if (e.type === 'TEXT' || e.type === 'MTEXT') addLines(linesOf(e), e.layer, false, loose);
  }
  const sizes = new Set<string>();
  if (pieces.length) {
    const tails = sizeTailsByName(pieces.map((p) => p.block));
    for (const p of pieces) {
      const size = bareSize(p.label?.trim() ?? tails.get(p.block) ?? '');
      if (size) sizes.add(size);
    }
  } else
    for (const l of loose) {
      const size = bareSize(l.value.trim());
      if (size) sizes.add(size);
    }
  return [...sizes];
}

const sizesDetail = (sizes: string[]) =>
  `${sizes.length} sizes: ${sizes.slice(0, SHOWN).join(', ')}${sizes.length > SHOWN ? '…' : ''}`;

/**
 * The refusal of an uploaded DXF that holds several sizes, or null when it is one size (or not a
 * DXF this check can read: the reader then says what is wrong with it). Our own output (its
 * manifest leads the file) and generated fusing sheets are trusted as they are.
 */
export function gradedDxfUploadRefusal(bytes: ArrayBuffer): UnsupportedFormat | null {
  let raw: RawDxf;
  try {
    const dec = loadDxf(bytes);
    if (dec.manifest || dec.generatedFusing) return null;
    raw = buildAst(dec.tok.tags);
  } catch {
    return null;
  }
  const sizes = dxfUploadSizes(raw);
  return sizes.length > 1 ? new UnsupportedFormat('graded-dxf', sizesDetail(sizes)) : null;
}

/** The refusal of a drop of several DXFs: one DXF per upload (several sizes come as DXF + RUL). */
export function dxfSetUploadRefusal(count: number): UnsupportedFormat {
  return new UnsupportedFormat('graded-dxf', `${count} DXF files`);
}

/**
 * The uploaded drawing as read still holds several sizes (labels the raw check missed, outlines of
 * several sizes nested in one block). Trusted as `gradedDxfUploadRefusal` trusts.
 */
export function gradedDxfReadRefusal(
  meta: { manifest: boolean; generatedFusing: boolean },
  seg: { sizes: { token: string }[]; pieces: { block: string; nested?: unknown }[] },
): UnsupportedFormat | null {
  if (meta.manifest || meta.generatedFusing) return null;
  if (seg.sizes.length > 1)
    return new UnsupportedFormat('graded-dxf', sizesDetail(seg.sizes.map((s) => s.token)));
  const nested = seg.pieces.filter((p) => p.nested).map((p) => p.block);
  if (!nested.length) return null;
  return new UnsupportedFormat(
    'graded-dxf',
    `several outlines nested in ${nested.slice(0, 6).join(', ')}${nested.length > 6 ? '…' : ''}`,
  );
}

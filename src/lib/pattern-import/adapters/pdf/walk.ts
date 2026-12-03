// One page's operator list → IR paths + raster placements + text-run origins (F1).
//
// What this walker keeps that the Ф0 probes proved necessary:
//  - the CTM through q/Q, `cm`, form XObjects (their /Matrix AND their /BBox as a clip) and
//    annotation appearance streams;
//  - line width and dash from `w`/`d` AND from ExtGState (`gs` LW/D), converted to mm with the
//    CTM in force at the PAINT operator (that is when PDF applies them);
//  - the optional-content (OCG) stack from marked content, kept SEPARATE from the q/Q graphics
//    state — BDC/EMC nest independently of q/Q in real files;
//  - colours as pdf.js 4.10 sends them (Uint8ClampedArray rgb 0..255; hex strings in 5.x);
//  - pdf.js 4.10 `constructPath` args `[ops, flatArgs, minMax]`.
// Clip is RECORDED on the style, never applied (contract §1, Codex H6).

import { clipFill, convexQuad, straightPenOutline } from './clip-fill';
import { visibleEdges } from '../../pieces/source-visibility';
import type {
  BoxMm,
  GuardCubic,
  GlyphClip,
  GuardSource,
  IRPath,
  PtMm,
  Style,
  WorkBudgetLike,
} from 'lib/pattern-import/types';

import {
  apply,
  boxOfPts,
  boxOfRect,
  flattenCubic,
  intersectBox,
  linScale,
  mul,
  type M6,
} from './geom';

type Ops = Record<string, number>;

/** Operator-list slice of pdf.js' `PDFOperatorList`. */
export type OpList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> };

export type OcResolver = (props: unknown) => string | null;

/** A placed image, before pixel lookup. `objId` null = inline image (data in `inline`). */
export type RasterPlacement = {
  op: number;
  objId: string | null;
  inline: unknown;
  widthPx: number;
  heightPx: number;
  /** Image unit square → page mm. */
  m: M6;
  bbox: BoxMm;
  layer: string | null;
};

/** Origin of a text-showing run (page mm) with the OCG in force — used to give IRText a layer. */
export type TextRun = { x: number; y: number; layer: string | null };

export type WalkOut = {
  paths: Omit<IRPath, 'id'>[];
  glyphClips: Record<string, GlyphClip>;
  glyphCurves: Record<number, GuardCubic[]>;
  guardSources: GuardSource[];
  styles: Style[];
  rasters: RasterPlacement[];
  textRuns: TextRun[];
  layersUsed: Set<string>;
  clipCount: number;
  /** Paint ops whose path was dropped (keepFills = false). */
  droppedFills: number;
};

type GState = {
  ctm: M6;
  lw: number;
  cap: number;
  dash: number[] | null;
  stroke: [number, number, number] | null;
  fill: [number, number, number] | null;
  clip: BoxMm | null;
  clipId: string | null;
  rectangularClip: boolean;
  clipQuad?: PtMm[];
  fillMasks: PtMm[][];
  glyphMasks: PtMm[][] | null;
  unknownFillClip: boolean;
  fillOpacity: number;
  clipPolygon?: PtMm[];
  localClipPolygon?: PtMm[];
  strokeOpacity: number;
  softMask: boolean;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

function rgbOf(a: unknown): [number, number, number] | null {
  if (typeof a === 'string') {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(a);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
  }
  if (a && typeof a === 'object' && 'length' in a) {
    const arr = Array.from(a as ArrayLike<unknown>);
    if (typeof arr[0] === 'string') return rgbOf(arr[0]);
    if (arr.length >= 3 && arr.slice(0, 3).every((v) => typeof v === 'number')) {
      return [
        Math.round(arr[0] as number),
        Math.round(arr[1] as number),
        Math.round(arr[2] as number),
      ];
    }
  }
  return null;
}

function dashOf(v: unknown): number[] | null {
  if (!v || typeof v !== 'object' || !('length' in v)) return null;
  const arr = Array.from(v as ArrayLike<number>).filter((x) => typeof x === 'number');
  if (!arr.length || arr.every((x) => x === 0)) return null;
  return arr;
}

export type WalkOpts = {
  ops: Ops;
  file: string;
  page: number;
  /** User space → page mm (y-up, origin at the view box's lower-left). */
  base: M6;
  sagittaMm: number;
  pageBox?: BoxMm;
  keepFills: boolean;
  ocName: OcResolver;
  /** C4: points made here are spent from it (adapters/budget.ts). */
  budget?: WorkBudgetLike;
};

export function walkOperatorList(ol: OpList, o: WalkOpts): WalkOut {
  const { ops: OPS, base } = o;
  const out: WalkOut = {
    paths: [],
    glyphClips: {},
    glyphCurves: {},
    guardSources: [],
    styles: [],
    rasters: [],
    textRuns: [],
    layersUsed: new Set(),
    clipCount: 0,
    droppedFills: 0,
  };
  const styleIds = new Map<string, number>();
  const styleOf = (s: Omit<Style, 'id'>): number => {
    const key = JSON.stringify(s);
    let id = styleIds.get(key);
    if (id === undefined) {
      id = out.styles.length;
      styleIds.set(key, id);
      out.styles.push({ id, ...s });
    }
    return id;
  };

  let st: GState = {
    ctm: base,
    lw: 1,
    cap: 0,
    dash: null,
    stroke: [0, 0, 0],
    fill: [0, 0, 0],
    clip: null,
    clipId: null,
    rectangularClip: true,
    fillMasks: [],
    glyphMasks: [],
    unknownFillClip: false,
    fillOpacity: 1,
    strokeOpacity: 1,
    softMask: false,
  };
  const stack: GState[] = [];
  // Marked-content stack: one entry per BMC/BDC; OC entries carry the OCG name, others null.
  const mc: (string | null)[] = [];
  const layer = (): string | null => {
    for (let k = mc.length - 1; k >= 0; k--) if (mc[k] !== null) return mc[k];
    return null;
  };

  // Pending path between constructPath and its paint op: flattened subpaths in page mm.
  type Subpath = { pts: PtMm[]; closed: boolean; curves?: GuardCubic[] };
  let pending: Subpath[] = [];
  // R10: the open subpath and the CURRENT POINT live as long as the path does (until its paint op
  // or `n`), not per constructPath — pdf.js splits one PDF path into several constructPath ops when
  // its operator list is flushed in chunks (and around path operators inside a text object), and the
  // next chunk then opens with `l`/`c` and no `m`. Starting that segment at the page origin drew
  // phantom lines from every tile corner. No current point (null) = the PDF never set one.
  let cur: Subpath | null = null;
  let cp: PtMm | null = null;
  let pendingClip = false;
  let curvedClip = false;
  let groupBbox: unknown = null;

  // Text state for run origins (only positions; glyph advances are not modelled).
  let tm: M6 = [1, 0, 0, 1, 0, 0];
  let tlm: M6 = [1, 0, 0, 1, 0, 0];
  let leading = 0;

  const setClip = (
    b: BoxMm,
    tag: string,
    rectangular: boolean,
    polygon?: PtMm[],
    quad?: PtMm[],
    knownMask = false,
    localPolygon?: PtMm[],
    glyphPolygon?: PtMm[],
  ) => {
    const parent = st.clip;
    const withinParent =
      st.rectangularClip &&
      (!parent ||
        (b.minX >= parent.minX &&
          b.maxX <= parent.maxX &&
          b.minY >= parent.minY &&
          b.maxY <= parent.maxY));
    st.clipPolygon = withinParent ? polygon : undefined;
    st.localClipPolygon = withinParent ? localPolygon : undefined;
    st.clipQuad = withinParent && quad?.length === 4 ? quad : undefined;
    st.unknownFillClip ||= !rectangular && !knownMask;
    st.rectangularClip &&= rectangular;
    const c = intersectBox(st.clip, b);
    st.clip = c;
    st.clipId = `${tag}:${r2(c.minX)},${r2(c.minY)},${r2(c.maxX)},${r2(c.maxY)}`;
    if (!rectangular)
      st.glyphMasks = st.glyphMasks && glyphPolygon ? [...st.glyphMasks, glyphPolygon] : null;
    out.glyphClips[st.clipId] = { box: c, masks: st.glyphMasks };
    out.clipCount++;
  };

  /** `close`: 'current' = `s` (= `h S`, only the open subpath); 'all' = a fill closes every one. */
  const emit = (
    op: number,
    stroked: boolean,
    filled: boolean,
    close: 'none' | 'current' | 'all',
  ) => {
    if (close === 'all') {
      for (const s of pending) if (s.pts.length > 2) s.closed = true;
    } else if (close === 'current' && cur && cur.pts.length > 2) cur.closed = true;
    if (!stroked && filled && !o.keepFills) {
      out.droppedFills++;
      return;
    }
    const L = layer();
    if (L) out.layersUsed.add(L);
    const sc = linScale(st.ctm);
    const style = styleOf({
      strokeRgb: stroked ? st.stroke : st.fill,
      widthMm: stroked ? st.lw * sc : 0,
      dash: stroked && st.dash ? st.dash.map((v) => v * sc) : null,
      layer: L,
      fill: filled,
      clip: st.clipId,
      ...(filled && !stroked && st.clipQuad && !st.softMask && st.fillOpacity === 1
        ? { clipQuad: st.clipQuad }
        : {}),
      ...(stroked && !filled && st.clipPolygon && st.strokeOpacity === 1 && !st.softMask
        ? { clipPolygon: st.clipPolygon }
        : {}),
      ...(st.localClipPolygon &&
      !st.softMask &&
      ((stroked && !filled && st.strokeOpacity === 1) ||
        (filled && !stroked && st.fillOpacity === 1))
        ? { localClipPolygon: st.localClipPolygon }
        : {}),
    });
    pending.forEach((s, sub) => {
      if (s.pts.length < 2) return;
      const pts =
        filled && !stroked && pending.length === 1 && st.fillMasks.length
          ? clipFill(s.pts, st.fillMasks)
          : s.pts;

      const bounds = o.pageBox ? intersectBox(st.clip, o.pageBox) : st.clip;
      const unknown =
        filled &&
        !stroked &&
        (!pts ||
          pending.length !== 1 ||
          st.unknownFillClip ||
          st.softMask ||
          st.fillOpacity !== 1 ||
          (bounds &&
            pts.some(
              (p) =>
                p.x < bounds.minX - 1e-5 ||
                p.x > bounds.maxX + 1e-5 ||
                p.y < bounds.minY - 1e-5 ||
                p.y > bounds.maxY + 1e-5,
            )));
      const shown =
        (s.closed || (pending.length === 1 && s.pts.length === 2 && !st.dash?.length)) &&
        stroked &&
        !filled &&
        st.rectangularClip &&
        st.strokeOpacity === 1 &&
        !st.softMask &&
        o.pageBox
          ? visibleEdges(s.pts, intersectBox(st.clip, o.pageBox), s.closed)
          : undefined;
      const paper = o.pageBox && intersectBox(st.clip, o.pageBox);
      const inset = stroked ? (st.lw * sc) / 2 : 0;
      const visibleMotif =
        paper &&
        st.rectangularClip &&
        !st.softMask &&
        pending.length === 1 &&
        (!filled || st.fillOpacity === 1) &&
        (!stroked || st.strokeOpacity === 1) &&
        s.pts.every(
          (p) =>
            p.x >= paper.minX + inset &&
            p.x <= paper.maxX - inset &&
            p.y >= paper.minY + inset &&
            p.y <= paper.maxY - inset,
        );
      if (
        stroked &&
        !filled &&
        Math.max(...(st.stroke ?? [0])) <= 0.3 * 255 &&
        (st.dash?.length || !s.closed)
      ) {
        const box = boxOfPts(s.pts);
        if (st.dash?.length || Math.max(box.maxX - box.minX, box.maxY - box.minY) <= 30) {
          out.guardSources.push({
            path: out.paths.length,
            clip:
              st.glyphMasks !== null && st.strokeOpacity === 1 && !st.softMask && o.pageBox
                ? intersectBox(st.clip, o.pageBox)
                : null,
            curves: s.curves,
          });
        }
      }
      if ((!stroked || !st.dash?.length) && s.curves?.length) {
        const box = boxOfPts(s.pts);
        if (Math.max(box.maxX - box.minX, box.maxY - box.minY) <= 30)
          out.glyphCurves[out.paths.length] = s.curves;
      }
      let motifPen: IRPath['motifPen'];
      if (
        stroked &&
        !filled &&
        !s.closed &&
        s.pts.length === 2 &&
        !s.curves?.length &&
        !st.dash?.length &&
        pending.length === 1 &&
        paper &&
        st.glyphMasks?.length === 1 &&
        st.glyphMasks[0].length === 4 &&
        st.strokeOpacity === 1 &&
        !st.softMask
      ) {
        const radius: [number, number, number, number] = [
          (st.ctm[0] * st.lw) / 2,
          (st.ctm[1] * st.lw) / 2,
          (st.ctm[2] * st.lw) / 2,
          (st.ctm[3] * st.lw) / 2,
        ];
        const poly = straightPenOutline(s.pts, { radius, cap: st.cap }, o.sagittaMm);
        const quad = convexQuad(st.glyphMasks[0]);
        if (poly && quad) {
          const { minX: x, minY: y, maxX: r, maxY: t } = paper;
          const visible = clipFill(poly, [
            quad,
            [
              { x, y },
              { x: r, y },
              { x: r, y: t },
              { x, y: t },
            ],
          ]);
          if (visible) motifPen = { radius, cap: st.cap, sagitta: o.sagittaMm, visible };
        }
      }
      out.paths.push({
        ...(st.cap &&
        stroked &&
        !filled &&
        !st.dash?.length &&
        !s.closed &&
        s.pts.length === 2 &&
        Math.hypot(s.pts[1].x - s.pts[0].x, s.pts[1].y - s.pts[0].y) <= 30
          ? { symbolCap: st.cap }
          : {}),
        ...(motifPen ? { motifPen } : {}),
        ...(st.softMask || (filled && st.fillOpacity !== 1) || (stroked && st.strokeOpacity !== 1)
          ? { unknownPaint: true as const }
          : {}),
        ...(visibleMotif ? { visibleMotif: true as const } : {}),
        ...(pts && pts !== s.pts ? { visibleFill: pts } : {}),
        ...(unknown ? { unknownFill: true as const } : {}),
        ...(shown ? { visibleEdges: shown } : {}),
        pts: s.pts,
        closed: s.closed,
        style,
        src: { file: o.file, page: o.page, op, sub },
      });
    });
  };

  const build = (pathOps: ArrayLike<number>, args: ArrayLike<number>) => {
    const m = st.ctm;
    let j = 0;
    /** A subpath to extend from the current point; after `h`/`re` a new one starts there. */
    const open = (from: PtMm) => {
      if (!cur) {
        cur = { pts: [from], closed: false };
        pending.push(cur);
      }
      return cur;
    };
    /** A segment with no current point is dropped (a PDF error; pdf.js' canvas treats it as a
     * moveTo): its end point starts a new subpath, nothing is drawn to it. */
    const moveTo = (p: PtMm) => {
      cur = { pts: [p], closed: false };
      pending.push(cur);
      cp = p;
    };
    // C4: one constructPath can hold a million curves of up to 4096 points each — paid as made.
    let made = 0;
    const curve = (from: PtMm, c1: PtMm, c2: PtMm, end: PtMm) => {
      const sub = open(from);
      const start = sub.pts.length - 1;
      flattenCubic(from, c1, c2, end, o.sagittaMm, sub.pts);
      (sub.curves ??= []).push({ from: start, to: sub.pts.length - 1, c1, c2 });
      made += sub.pts.length - 1 - start;
      cp = sub.pts[sub.pts.length - 1];
    };
    for (let k = 0; k < pathOps.length; k++) {
      const op = pathOps[k];
      if (made > 4096) {
        o.budget?.spend(made, `the paths of page ${o.page + 1}`);
        made = 0;
      }
      if (op === OPS.moveTo) {
        moveTo(apply(m, args[j], args[j + 1]));
        made++;
        j += 2;
      } else if (op === OPS.lineTo) {
        const p = apply(m, args[j], args[j + 1]);
        if (cp) {
          open(cp).pts.push(p);
          cp = p;
        } else moveTo(p);
        made++;
        j += 2;
      } else if (op === OPS.curveTo) {
        curvedClip = true;
        const p0 = cp;
        if (!p0) moveTo(apply(m, args[j + 4], args[j + 5]));
        else
          curve(
            p0,
            apply(m, args[j], args[j + 1]),
            apply(m, args[j + 2], args[j + 3]),
            apply(m, args[j + 4], args[j + 5]),
          );
        j += 6;
      } else if (op === OPS.curveTo2) {
        curvedClip = true;
        // `v`: first control point = current point.
        const p0 = cp;
        if (!p0) moveTo(apply(m, args[j + 2], args[j + 3]));
        else curve(p0, p0, apply(m, args[j], args[j + 1]), apply(m, args[j + 2], args[j + 3]));
        j += 4;
      } else if (op === OPS.curveTo3) {
        curvedClip = true;
        // `y`: second control point = end point.
        const p0 = cp;
        const p3 = apply(m, args[j + 2], args[j + 3]);
        if (!p0) moveTo(p3);
        else curve(p0, apply(m, args[j], args[j + 1]), p3, p3);
        j += 4;
      } else if (op === OPS.closePath) {
        // `h`: the current point returns to the subpath's start; the next `l` opens a new one there.
        if (cur) {
          cur.closed = true;
          cp = cur.pts[0];
        }
        cur = null;
      } else if (op === OPS.rectangle) {
        const x = args[j];
        const y = args[j + 1];
        const w = args[j + 2];
        const h = args[j + 3];
        const r = {
          pts: [apply(m, x, y), apply(m, x + w, y), apply(m, x + w, y + h), apply(m, x, y + h)],
          closed: true,
        };
        pending.push(r);
        // `re` = `m l l l h`: the current point is its first corner, the subpath is complete.
        cp = r.pts[0];
        cur = null;
        made += 4;
        j += 4;
      }
    }
    o.budget?.spend(made, `the paths of page ${o.page + 1}`);
  };

  const fnArray = ol.fnArray;
  const argsArray = ol.argsArray;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const a = argsArray[i] as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.restore:
        st = stack.pop() ?? st;
        break;
      case OPS.transform:
        st.ctm = mul(st.ctm, a as number[]);
        break;
      case OPS.beginGroup: {
        const g = a[0] as { bbox?: unknown } | undefined;
        groupBbox = g?.bbox ?? null;
        break;
      }
      case OPS.endGroup:
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...st });
        const matrix = a[0] as number[] | null;
        if (matrix && matrix.length === 6) st.ctm = mul(st.ctm, matrix);
        const bbox = (a[1] as number[] | null) ?? (groupBbox as number[] | null);
        groupBbox = null;
        if (bbox && bbox.length === 4)
          setClip(
            boxOfRect(st.ctm, bbox),
            `f${i}`,
            (st.ctm[1] === 0 && st.ctm[2] === 0) || (st.ctm[0] === 0 && st.ctm[3] === 0),
          );
        break;
      }
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.beginAnnotation: {
        // [id, rect, transform, matrix, hasOwnCanvas]; appearance starts from the page default.
        stack.push({ ...st });
        const rect = a[1] as number[] | null;
        st = {
          ...st,
          ctm: base,
          clip: null,
          clipId: null,
          clipQuad: undefined,
          fillMasks: [],
          glyphMasks: [],
          unknownFillClip: false,
          clipPolygon: undefined,
          localClipPolygon: undefined,
          rectangularClip: true,
        };
        if (rect && rect.length === 4)
          setClip(boxOfRect(base, rect), `a${i}`, base[1] === 0 && base[2] === 0);
        if (Array.isArray(a[2])) st.ctm = mul(st.ctm, a[2] as number[]);
        if (Array.isArray(a[3])) st.ctm = mul(st.ctm, a[3] as number[]);
        break;
      }
      case OPS.endAnnotation:
        st = stack.pop() ?? st;
        break;
      case OPS.setLineCap:
        if (typeof a[0] === 'number') st.cap = a[0];
        break;
      case OPS.setLineWidth:
        st.lw = a[0] as number;
        break;
      case OPS.setDash:
        st.dash = dashOf(a[0]);
        break;
      case OPS.setGState:
        for (const [k, v] of (a[0] as [string, unknown][]) ?? []) {
          if (k === 'LW' && typeof v === 'number') st.lw = v;
          else if (k === 'LC' && typeof v === 'number') st.cap = v;
          else if (k === 'D' && Array.isArray(v)) st.dash = dashOf(v[0]);
          else if (k === 'ca' && typeof v === 'number') st.fillOpacity = v;
          else if (k === 'CA' && typeof v === 'number') st.strokeOpacity = v;
          else if (k === 'SMask') st.softMask = v !== false && v !== null;
        }
        break;
      case OPS.setStrokeRGBColor:
        st.stroke = rgbOf(a);
        break;
      case OPS.setFillRGBColor:
        st.fill = rgbOf(a);
        break;
      case OPS.setStrokeColorN:
      case OPS.setStrokeColor:
        // pdf.js 4.10 converts plain colours to RGB ops; what is left here is a pattern/shading.
        st.stroke = rgbOf(a);
        break;
      case OPS.setFillColorN:
      case OPS.setFillColor:
        st.fill = rgbOf(a);
        break;
      case OPS.beginMarkedContentProps:
        mc.push(a[0] === 'OC' ? o.ocName(a[1]) : null);
        break;
      case OPS.beginMarkedContent:
        mc.push(null);
        break;
      case OPS.endMarkedContent:
        mc.pop();
        break;
      case OPS.constructPath:
        build(a[0] as ArrayLike<number>, a[1] as ArrayLike<number>);
        break;
      case OPS.clip:
      case OPS.eoClip:
        pendingClip = true;
        break;
      case OPS.stroke:
        emit(i, true, false, 'none');
        break;
      case OPS.closeStroke:
        emit(i, true, false, 'current');
        break;
      case OPS.fill:
      case OPS.eoFill:
        emit(i, false, true, 'all');
        break;
      case OPS.fillStroke:
      case OPS.eoFillStroke:
        emit(i, true, true, 'all');
        break;
      case OPS.closeFillStroke:
      case OPS.closeEOFillStroke:
        emit(i, true, true, 'all');
        break;
      case OPS.endPath:
        break;
      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setTextMatrix:
        tm = (a as number[]).slice(0, 6) as M6;
        tlm = tm;
        break;
      case OPS.setLeading:
        leading = a[0] as number;
        break;
      case OPS.moveText:
      case OPS.setLeadingMoveText:
        if (fn === OPS.setLeadingMoveText) leading = -(a[1] as number);
        tlm = mul(tlm, [1, 0, 0, 1, a[0] as number, a[1] as number]);
        tm = tlm;
        break;
      case OPS.nextLine:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        tlm = mul(tlm, [1, 0, 0, 1, 0, -leading]);
        tm = tlm;
        if (fn !== OPS.nextLine) recordRun();
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        recordRun();
        break;
      case OPS.paintImageXObject:
        placeImage(i, (a[0] as string) ?? null, null, a[1] as number, a[2] as number, st.ctm);
        break;
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        const img = a[0] as { width?: number; height?: number } | undefined;
        placeImage(i, null, img, img?.width ?? 0, img?.height ?? 0, st.ctm);
        break;
      }
      case OPS.paintImageXObjectRepeat: {
        // [objId, scaleX, scaleY, positions]
        const pos = (a[3] as ArrayLike<number>) ?? [];
        for (let k = 0; k + 1 < pos.length; k += 2) {
          const m = mul(st.ctm, [a[1] as number, 0, 0, a[2] as number, pos[k], pos[k + 1]]);
          placeImage(i, a[0] as string, null, 0, 0, m);
        }
        break;
      }
      default:
        break;
    }
    // A clip takes effect after the painting operator that ends its path (`W n`, `W f`, …).
    if (
      fn === OPS.endPath ||
      fn === OPS.stroke ||
      fn === OPS.closeStroke ||
      fn === OPS.fill ||
      fn === OPS.eoFill ||
      fn === OPS.fillStroke ||
      fn === OPS.eoFillStroke ||
      fn === OPS.closeFillStroke ||
      fn === OPS.closeEOFillStroke
    ) {
      if (pendingClip) {
        const all = pending.flatMap((s) => s.pts);
        if (all.length) {
          const box = boxOfPts(all);
          const corners =
            all.length === 5 && all[0].x === all[4].x && all[0].y === all[4].y
              ? all.slice(0, 4)
              : all;
          const exact =
            pending.length === 1 &&
            corners.length === 4 &&
            new Set(corners.map((p) => p.x + ',' + p.y)).size === 4 &&
            corners.every(
              (p, j) =>
                (p.x === box.minX || p.x === box.maxX) &&
                (p.y === box.minY || p.y === box.maxY) &&
                (p.x === corners[(j + 1) % 4].x || p.y === corners[(j + 1) % 4].y),
            );
          const smallPolygon =
            corners.length >= 3 &&
            corners.length <= 192 &&
            Math.max(box.maxX - box.minX, box.maxY - box.minY) < 25;
          const polygon =
            pending.length === 1 &&
            pending[0].closed &&
            !exact &&
            !curvedClip &&
            (corners.length === 3 || corners.length === 4)
              ? corners
              : undefined;
          const mask =
            !exact && !curvedClip && pending.length === 1 ? convexQuad(corners) : undefined;
          if (mask) st.fillMasks = [...st.fillMasks, mask];
          const quad =
            pending.length === 1 &&
            pending[0].closed &&
            !curvedClip &&
            corners.length === 4 &&
            box.maxX - box.minX < 15 &&
            box.maxY - box.minY < 15
              ? corners
              : undefined;
          const localPolygon =
            !exact && pending.length === 1 && pending[0].closed && smallPolygon
              ? corners
              : undefined;
          setClip(
            box,
            `c${i}`,
            exact && !curvedClip,
            polygon,
            quad,
            !!mask,
            localPolygon,
            pending.length === 1 ? corners : undefined,
          );
        } else {
          st.rectangularClip = false;
          st.clipQuad = undefined;
          st.unknownFillClip = true;
          st.clipPolygon = undefined;
          st.localClipPolygon = undefined;
        }
        pendingClip = false;
      }
      pending = [];
      curvedClip = false;
      cur = null;
      cp = null;
    }
  }
  return out;

  function recordRun() {
    const p = apply(mul(st.ctm, tm), 0, 0);
    out.textRuns.push({ x: p.x, y: p.y, layer: layer() });
  }

  function placeImage(
    op: number,
    objId: string | null,
    inline: unknown,
    w: number,
    h: number,
    m: M6,
  ) {
    const L = layer();
    if (L) out.layersUsed.add(L);
    out.rasters.push({
      op,
      objId,
      inline,
      widthPx: w,
      heightPx: h,
      m,
      bbox: boxOfRect(m, [0, 0, 1, 1]),
      layer: L,
    });
  }
}

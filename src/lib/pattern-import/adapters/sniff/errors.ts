// F12/F17 · The typed refusal every vector adapter (and the sniffer) throws instead of guessing.
// It crosses the worker boundary as `{type:'error', code:'unsupported-format', message}`, so the
// message is written for the operator and is COMPLETE on its own: what the file is + what to do
// (`hint`, the concrete export instruction). `code` is for code that catches it in the same realm.
// Menu paths are kept generic where the exact wording of a vendor's current menu is not verified
// ("its AAMA/ASTM DXF export"), never invented.

export type UnsupportedCode =
  | 'empty' // zero bytes
  | 'unknown-format' // no signature we know
  | 'eps-postscript' // EPS / PostScript without a PDF stream — we do not interpret PostScript
  | 'ai-postscript' // Illustrator ≤ 8 (pure PostScript) or an .ai saved without PDF compatibility
  | 'ai-no-pdf-content' // modern .ai whose PDF part is Adobe's "saved without PDF Content" placeholder
  | 'not-svg' // the SVG adapter got a file with no <svg> root
  | 'not-hpgl' // the HPGL adapter got binary or text with no plotter commands
  | 'hpgl-no-geometry' // valid HPGL that draws nothing
  | 'hpgl-pe-malformed' // HP-GL/2 polyline-encoded data we cannot decode
  | 'svgz-unsupported' // gzip-compressed SVG in a runtime without DecompressionStream
  // F17 · native CAD and other files that are not drawings we read — each with its export path
  | 'dwg' // AutoCAD DWG (`AC10xx` magic)
  | 'clo-native' // CLO 3D project / garment / avatar / fabric (.zprj .zpac .avt .zfab)
  | 'gerber-accumark' // Gerber AccuMark data or an AccuMark ZIP export (.pce .rul .mdl inside)
  | 'lectra-modaris' // Lectra Modaris model / piece / variant (.mdl .iba .vet)
  | 'cad-model-mdl' // a lone .mdl: Lectra Modaris or Gerber AccuMark model, not told apart
  | 'optitex-native' // Optitex pattern / marker (.pds .mrk)
  | 'valentina-pattern' // Valentina / Seamly2D parametric pattern (.val .sm2d)
  | 'valentina-measurements' // Valentina / Seamly2D measurements (.vit .vst .smis .smms)
  | 'pdf-password' // PDF that needs a password to open
  | 'pdf-no-curves' // PDF whose pages are pictures — no vector drawing (docs/pattern-pdf-etalon.md)
  | 'office-document' // Word / Excel / PowerPoint / OpenDocument
  | 'image-unsupported' // an image container the raster adapter does not decode (HEIC, PSD…)
  | 'zip-archive' // any other ZIP — the importer does not open archives
  // RUL · an AAMA/ASTM grade rule table (text .rul) — read only together with its base-size DXF
  | 'rul-alone' // a RUL without the base DXF it grades (or with something that is not that DXF)
  | 'rul-invalid' // a RUL / base DXF pair we cannot grade exactly: malformed, or not matching
  | 'rul-dxf-sized' // the DXF of the pair already holds its sizes: the session reads it alone
  | 'rul-limit' // a well-formed pair the importer does not grade yet (the limit is ours)
  // owner decision 19.12: an upload is one single-size DXF or a base DXF + its RUL, nothing else
  | 'graded-dxf'; // an uploaded DXF with several sizes in it, or several DXFs (one per size)

type Refusal = { what: string; hint: string };

const DXF_HINT = 'export the pieces as AAMA/ASTM DXF (or plain DXF) and drop the DXF here';

const REFUSALS: Record<UnsupportedCode, Refusal> = {
  empty: { what: 'The file is empty.', hint: 'Check the export finished and drop it again.' },
  'unknown-format': {
    what: 'The file is not a format the importer reads.',
    hint: 'Drop a PDF, DXF, PLT/HPGL, SVG, AI or a scan (PNG/JPG/TIFF).',
  },
  'eps-postscript': {
    what: 'This is an EPS/PostScript file. The importer does not interpret PostScript —',
    hint: 're-export it as PDF (or SVG/DXF) and import that.',
  },
  'ai-postscript': {
    what: 'This Illustrator file has no PDF part (Illustrator 8 or older, or saved without "Create PDF Compatible File").',
    hint: 'Re-save it with PDF compatibility, or export PDF/SVG.',
  },
  'ai-no-pdf-content': {
    what: 'This Illustrator file was saved without PDF content, so only Illustrator can read its drawing.',
    hint: 'Re-save it with "Create PDF Compatible File" on, or export PDF/SVG.',
  },
  'not-svg': { what: 'The file has no <svg> root element.', hint: 'Export a real SVG or a PDF.' },
  'not-hpgl': {
    what: 'The file is not readable plotter (PLT/HPGL) text.',
    hint: 'Plot to an HP-GL/2 file again, or export DXF/PDF.',
  },
  'hpgl-no-geometry': {
    what: 'The plotter file draws nothing (no pen-down moves, arcs or labels).',
    hint: 'Check the plot job included the pieces.',
  },
  'hpgl-pe-malformed': {
    what: 'The HP-GL/2 encoded polylines (PE) in this file could not be decoded.',
    hint: 'Plot as plain HP-GL (PU/PD) or export DXF instead.',
  },
  'svgz-unsupported': {
    what: 'Compressed SVG (.svgz) cannot be opened here —',
    hint: 'unzip it to .svg first.',
  },
  dwg: {
    what: 'This is a DWG drawing (AutoCAD native format), not DXF.',
    hint: 'Open it in AutoCAD (or the CAD that made it) and save/export it as DXF — AutoCAD R2000 or R12 DXF, or AAMA/ASTM DXF for patterns — then drop the DXF here.',
  },
  'clo-native': {
    what: 'This is a CLO 3D file (project .zprj, garment .zpac, avatar .avt or fabric .zfab); only CLO can open it.',
    hint: 'In CLO, open the project and use its 2D pattern export to DXF (AAMA/ASTM DXF), for a graded pattern the base size DXF + RUL, then drop it here.',
  },
  'gerber-accumark': {
    what: 'This is Gerber AccuMark data (pieces, models or rule tables, as in an AccuMark ZIP export); only AccuMark can open it.',
    hint: `From AccuMark, ${DXF_HINT}. Gerber plot files (.plt/.cut, HPGL) are read too.`,
  },
  'lectra-modaris': {
    what: 'This is a Lectra Modaris file (model .mdl, piece .iba or variant .vet); only Modaris can open it.',
    hint: `From Modaris, ${DXF_HINT}. A Lectra plot file (.plt, HPGL) is read too.`,
  },
  'cad-model-mdl': {
    what: 'This is a pattern-CAD model file (.mdl, from Lectra Modaris or Gerber AccuMark); only that CAD can open it.',
    hint: `From that CAD, ${DXF_HINT}.`,
  },
  'optitex-native': {
    what: 'This is an Optitex file (pattern .pds or marker .mrk); only Optitex can open it.',
    hint: `From Optitex, ${DXF_HINT}.`,
  },
  'valentina-pattern': {
    what: 'This is a Valentina / Seamly2D pattern (.val / .sm2d) — a parametric recipe, not drawn pieces.',
    hint: 'Open it in Valentina/Seamly2D with its measurements, export the pieces from the layout as DXF (AAMA if offered), SVG or PDF, and drop that here.',
  },
  'valentina-measurements': {
    what: 'This is a Valentina / Seamly2D measurements file (.vit / .vst / .smis / .smms), not a pattern.',
    hint: 'Open the pattern (.val / .sm2d) that uses it, export the pieces as DXF, SVG or PDF, and drop that here.',
  },
  'pdf-password': {
    what: 'This PDF is password-protected, so its drawing cannot be read.',
    hint: 'Open it with the password and save or print it to a new PDF without security (or ask the sender for an unprotected copy), then drop that here.',
  },
  'pdf-no-curves': {
    what: 'This PDF has no vector drawing — its pages are pictures, not cut lines.',
    hint: 'Export the pattern as a vector PDF (or DXF/SVG) and drop that here. A scan of a pattern is not imported.',
  },
  'office-document': {
    what: 'This is an office document (Word, Excel, PowerPoint or OpenDocument), not a pattern drawing.',
    hint: 'If the pattern is inside it, export or print that page to PDF at 100% scale and drop the PDF here.',
  },
  'image-unsupported': {
    what: 'This image format is not read (only PNG, JPG, TIFF, GIF, WebP and BMP scans are).',
    hint: 'Save it as PNG, JPG or TIFF keeping its dpi (scanned at 100%), or drop the vector PDF/SVG/DXF it came from.',
  },
  'rul-alone': {
    what: 'This is an AAMA/ASTM grade rule table (.rul): it holds the grading, not the pieces.',
    hint: 'Drop it together with its base-size DXF (the AAMA/ASTM DXF exported with it, one DXF + one RUL).',
  },
  'rul-invalid': {
    what: 'The grade rule table (.rul) and its DXF cannot be graded exactly, so nothing was graded.',
    hint: 'Re-export the base size DXF and its RUL together from the pattern CAD (AAMA/ASTM, with grading).',
  },
  'rul-dxf-sized': {
    what: 'The DXF already holds its sizes, so the grade rule table (.rul) was not applied.',
    hint: 'Nothing to do: the sizes are read from the DXF.',
  },
  'rul-limit': {
    what: 'The importer does not grade this pair yet — the files are fine, the limit is ours.',
    hint: 'Drop the base size DXF alone to read that one size; the case is reported to the developers.',
  },
  'graded-dxf': {
    what: 'This upload holds several sizes; only one base-size DXF is read.',
    hint: 'Export the base size as DXF + RUL from the CAD and drop both files (or their zip).',
  },
  'zip-archive': {
    what: 'This is a ZIP archive; the importer does not open archives.',
    hint: 'Unzip it and drop the pattern files themselves (PDF, DXF, PLT, SVG, AI or scans) here.',
  },
};

/** Operator wording of a refusal: `what` + `hint`. */
export function refusalMessage(code: UnsupportedCode): string {
  const r = REFUSALS[code];
  return `${r.what} ${r.hint}`;
}

/**
 * A grading refusal as the session words it (`<rul> + <dxf>: <what> <hint> (<detail>)`) → its
 * detail alone (the piece, the point, the rule), or null when the message is not one.
 */
export function gradeRefusalDetail(message: string): string | null {
  for (const code of ['rul-invalid', 'rul-limit'] as const) {
    const at = message.indexOf(refusalMessage(code));
    if (at < 0) continue;
    const rest = message.slice(at + refusalMessage(code).length).trim();
    return rest.replace(/^\(/, '').replace(/\)$/, '') || REFUSALS[code].what;
  }
  return null;
}

/** The concrete export instruction alone. */
export function refusalHint(code: UnsupportedCode): string {
  return REFUSALS[code].hint;
}

export class UnsupportedFormat extends Error {
  readonly code: UnsupportedCode;
  readonly detail?: string;
  /** What to do instead — already part of `message`, kept apart for UIs that lay it out. */
  readonly hint: string;
  constructor(code: UnsupportedCode, detail?: string) {
    const msg = refusalMessage(code);
    super(detail ? `${msg} (${detail})` : msg);
    this.name = 'UnsupportedFormat';
    this.code = code;
    this.detail = detail;
    this.hint = refusalHint(code);
  }
}

export function isUnsupportedFormat(e: unknown): e is UnsupportedFormat {
  return (
    e instanceof Error &&
    e.name === 'UnsupportedFormat' &&
    typeof (e as UnsupportedFormat).code === 'string'
  );
}

/** DWG release by its magic (`AC1032` → "AutoCAD 2018+"), for the refusal detail. */
export function dwgRelease(magic: string): string {
  const R: Record<string, string> = {
    AC1006: 'R10',
    AC1009: 'R11/R12',
    AC1012: 'R13',
    AC1014: 'R14',
    AC1015: 'AutoCAD 2000',
    AC1018: 'AutoCAD 2004',
    AC1021: 'AutoCAD 2007',
    AC1024: 'AutoCAD 2010',
    AC1027: 'AutoCAD 2013',
    AC1032: 'AutoCAD 2018+',
  };
  return R[magic] ? `${magic}, ${R[magic]}` : magic;
}

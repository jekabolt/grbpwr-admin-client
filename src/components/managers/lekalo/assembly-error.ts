/** Kinds follow the 3D assembly error catalog: each names what the user changes to resolve it. */
export type AssemblyKind =
  | 'seam'
  | 'placement'
  | 'piece-mesh'
  | 'fold'
  | 'hem'
  | 'pleat'
  | 'collar'
  | 'fastener'
  | 'project-data'
  | 'material'
  | 'mannequin'
  | 'runtime';

/** Fixes wired to existing workbench actions; the checklist drops a fix its target cannot take. */
export type FixId = 'skip' | 'step-apart' | 'reset-layout' | 'fast' | 'hold-out' | 'retry';

export type AssemblyTarget = Readonly<{
  pieceId?: string;
  /** Every piece the message names, the first one is pieceId. */
  pieceIds?: readonly string[];
  seamId?: string;
  markId?: string;
  operationId?: string;
}>;

/** What the classifier knows about the project, so names and solver indices resolve to targets. */
export type AssemblyContext = Readonly<{
  pieces?: readonly Readonly<{ pieceId: string; name?: string }>[];
  seams?: readonly Readonly<{ id: string; name: string; operationNumber: number }>[];
  /** The solver's cloth panels and garment triangles, in the order the request sent them. */
  panels?: readonly Readonly<{
    id: string;
    vertexStart: number;
    vertexCount: number;
    sourcePieceId?: string;
  }>[];
  triangles?: readonly (readonly number[])[];
}>;

type Rule = Readonly<{
  kind: AssemblyKind;
  test: RegExp;
  /** The row's short «what», 1–3 lowercase words. */
  what: string;
  fixes?: readonly FixId[];
}>;

const DEFAULT_FIXES: Readonly<Record<AssemblyKind, readonly FixId[]>> = {
  seam: ['skip'],
  placement: ['step-apart', 'reset-layout'],
  'piece-mesh': ['fast', 'hold-out'],
  fold: [],
  hem: [],
  pleat: [],
  collar: [],
  fastener: [],
  'project-data': [],
  material: [],
  mannequin: ['retry'],
  runtime: ['retry', 'fast'],
};

const DEFAULT_WHAT: Readonly<Record<AssemblyKind, string>> = {
  seam: 'seam',
  placement: 'placement',
  'piece-mesh': 'mesh',
  fold: 'fold',
  hem: 'hem',
  pleat: 'pleat',
  collar: 'collar',
  fastener: 'fastening',
  'project-data': 'project',
  material: 'fabric',
  mannequin: 'mannequin',
  runtime: 'stopped',
};

// Order matters: the first match wins, so narrow wording comes before the broad nouns.
const RULES: readonly Rule[] = [
  {
    kind: 'mannequin',
    test: /mannequin (?:geometry )?is unavailable|has no mannequin|rendered lekalo mannequin/i,
    what: 'no mannequin',
  },
  { kind: 'mannequin', test: /mannequin winding|avatar/i, what: 'mannequin mesh' },
  { kind: 'runtime', test: /webgpu/i, what: 'no webgpu', fixes: ['fast'] },
  {
    kind: 'runtime',
    test: /cloth session ended|frame stream ended|simulate again/i,
    what: 'stopped',
    fixes: ['retry'],
  },
  {
    kind: 'runtime',
    test: /cloth grab|grab target|holding the cloth|cannot be held there|mouse attachment|drag (?:command|target)|begin a cloth grab|at the grab/i,
    what: 'cloth grab',
    fixes: ['retry'],
  },
  {
    kind: 'runtime',
    test: /solver module|seamstress unavailable|packed cloth/i,
    what: 'solver offline',
    fixes: ['retry'],
  },
  {
    kind: 'placement',
    test: /initial intersection|touching\/coplanar|separation must be positive|zero separation|reset the arrangement/i,
    what: 'pieces touch',
    fixes: ['step-apart', 'reset-layout'],
  },
  {
    kind: 'placement',
    test: /cannot start drape|cannot settle cloth|fast settling|rest before switching/i,
    what: 'drape start',
    fixes: ['reset-layout', 'retry'],
  },
  { kind: 'placement', test: /sleeve does not clear/i, what: 'sleeve clash' },
  {
    kind: 'placement',
    test: /missing placement|initial placement .*missing|missing staged piece/i,
    what: 'no placement',
    fixes: ['reset-layout'],
  },
  {
    kind: 'placement',
    test: /non-finite placement|placement coordinates|placement changed/i,
    what: 'bad placement',
    fixes: ['reset-layout'],
  },
  {
    kind: 'piece-mesh',
    test: /exceeds [\d,]+ vertices|increase cell size|frame is too large/i,
    what: 'mesh too dense',
    fixes: ['fast'],
  },
  {
    kind: 'piece-mesh',
    test: /degenerate cloth triangle|degenerate (?:initial )?face/i,
    what: 'bad triangle',
  },
  { kind: 'piece-mesh', test: /do not cover the cut outline/i, what: 'mesh gaps' },
  { kind: 'piece-mesh', test: /crosses or touches itself/i, what: 'outline crosses' },
  { kind: 'piece-mesh', test: /mesh vertex for a seam/i, what: 'seam off mesh' },
  { kind: 'piece-mesh', test: /duplicate panel id/i, what: 'duplicate piece' },
  {
    kind: 'piece-mesh',
    test: /has no triangles|manifold triangle edges|cloth topology|invalid cloth triangle|vertex range for panel|every cloth vertex|fitting mesh for|attachment falls outside|cut chart is missing|finished cut no longer meets|no support for the sewn back/i,
    what: 'mesh broken',
  },
  { kind: 'hem', test: /cuff press/i, what: 'cuff press' },
  {
    kind: 'hem',
    test: /3d hem|the hem needs|hem endpoint|hem crease|hem creates|double-turn hem|finished hem/i,
    what: 'hem fold',
  },
  {
    kind: 'hem',
    test: /pinking|one finish per edge|finish refers|finish before|sharp corner|longer section of the edge/i,
    what: 'edge finish',
  },
  { kind: 'hem', test: /bartack|topstitch/i, what: 'stitching' },
  {
    kind: 'fold',
    test: /allowance press|pressed seam|pressing operation|allowance seating|share the same strip/i,
    what: 'press clash',
  },
  {
    kind: 'pleat',
    test: /pleat|knife|insert the return|early insertion|finished back requires|degenerate cloth crease|folded return|gather/i,
    what: 'pleat',
  },
  { kind: 'collar', test: /yoke/i, what: 'yoke' },
  { kind: 'collar', test: /collar|neckline|roll hinge|source roll|roll edge/i, what: 'collar' },
  {
    kind: 'collar',
    test: /unique inner sewing run|cut span reverses/i,
    what: 'cut span',
  },
  { kind: 'project-data', test: /at least one cloth panel/i, what: 'no pieces' },
  { kind: 'project-data', test: /\bdarts?\b/i, what: 'dart' },
  { kind: 'project-data', test: /chest/i, what: 'chest' },
  { kind: 'project-data', test: /simulation pin/i, what: 'pins' },
  {
    kind: 'project-data',
    test: /assembly support|refers to missing|preset is bound|sewing line inside the cutting|unlink the pair/i,
    what: 'project',
  },
  { kind: 'fastener', test: /zip(?:per)?\b|zipper/i, what: 'zipper' },
  { kind: 'fastener', test: /buttonhole|button/i, what: 'buttons' },
  { kind: 'fastener', test: /elastic/i, what: 'elastic' },
  { kind: 'fastener', test: /placket/i, what: 'placket' },
  { kind: 'fastener', test: /waistband/i, what: 'waistband' },
  { kind: 'fastener', test: /cord segment|eyelet|lacing/i, what: 'lacing' },
  { kind: 'fastener', test: /closure|fasten/i, what: 'fastening' },
  { kind: 'seam', test: /cut-on-fold/i, what: 'cut on fold' },
  { kind: 'material', test: /quilting needs the fast mesh/i, what: 'quilting', fixes: ['fast'] },
  { kind: 'fold', test: /two folds share|duplicate authored fold/i, what: 'folds overlap' },
  {
    kind: 'fold',
    test: /fold does not match the cut|must cross the cut outline|no longer matches the cloth mesh|fold lines differ|fold does not reach the cut/i,
    what: 'fold off cut',
  },
  {
    kind: 'fold',
    test: /folded cloth panels must have/i,
    what: 'fold mesh',
    fixes: ['fast'],
  },
  {
    kind: 'fold',
    test: /fold|crease|iron area|upper area|hinge panel|stationary side/i,
    what: 'fold',
  },
  { kind: 'material', test: /grain/i, what: 'grain' },
  { kind: 'material', test: /interfacing|fusing/i, what: 'interfacing' },
  { kind: 'material', test: /reinforcement/i, what: 'reinforcement' },
  {
    kind: 'material',
    test: /fabric|friction|thickness|quilting|stiffness|collision distance|damping|wind limits|bending|ogc radius|trust-region/i,
    what: 'fabric',
  },
  { kind: 'seam', test: /notch/i, what: 'notches' },
  { kind: 'seam', test: /stitch line for|stitch contour/i, what: 'stitch line' },
  {
    kind: 'seam',
    test: /seam span|span on each side|select a span|cut span|sewing contour/i,
    what: 'seam span',
  },
  { kind: 'seam', test: /underarm seam/i, what: 'no underarm' },
  { kind: 'seam', test: /stitch pairs?\b/i, what: 'stitch pairs' },
  { kind: 'seam', test: /seam id|unknown piece|seam endpoints/i, what: 'seam data' },
  { kind: 'seam', test: /mirrored pieces|linked sewing/i, what: 'linked seam' },
  {
    kind: 'seam',
    test: /sewing operation|supporting seam|layer stitching|seam|sewing|sewn|stitch/i,
    what: 'seam',
  },
  {
    kind: 'project-data',
    test: /\bgrade\b|\bsize\b|dxf|contour (?:point|edge)/i,
    what: 'pattern changed',
  },
];

export function classifyAssemblyMessage(message: string): Rule | undefined {
  return RULES.find(({ test }) => test.test(message));
}

export class AssemblyError extends Error {
  readonly kind: AssemblyKind;
  readonly code?: string;
  readonly target?: AssemblyTarget;
  readonly fixes: readonly FixId[];
  /** Short row text, 1–3 lowercase words. */
  readonly what: string;

  constructor(
    kind: AssemblyKind,
    message: string,
    options: Readonly<{
      code?: string;
      target?: AssemblyTarget;
      fixes?: readonly FixId[];
      what?: string;
      cause?: unknown;
    }> = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AssemblyError';
    const rule = classifyAssemblyMessage(message);
    const same = rule?.kind === kind ? rule : undefined;
    this.kind = kind;
    this.code = options.code;
    this.target = options.target;
    this.what = options.what ?? same?.what ?? DEFAULT_WHAT[kind];
    this.fixes = options.fixes ?? same?.fixes ?? DEFAULT_FIXES[kind];
  }
}

const lower = (value: string) => value.trim().toLowerCase();

function pieceTokens(message: string) {
  const tokens: string[] = [];
  const add = (value: string | undefined) => {
    for (const part of value?.split(/,\s*|\s+and\s+/) ?? []) {
      const token = part.trim().replace(/[.:]$/, '');
      if (token && !tokens.includes(token)) tokens.push(token);
    }
  };
  for (const pattern of [
    / (?:on|for) (?:#\d+ )?(.+?)(?: before|\.(?:\s|$)|:|$)/gi,
    /default (.+?) sleeve/gi,
    /(?:panel|piece) (?:id )?(\S+?)(?: has| is|\.|$)/gi,
  ])
    for (const match of message.matchAll(pattern)) add(match[1]);
  return tokens;
}

function resolvePieces(message: string, context: AssemblyContext) {
  const tokens = pieceTokens(message);
  if (!context.pieces) return tokens.filter((token) => !/\s/.test(token));
  const found: string[] = [];
  for (const token of tokens) {
    const key = lower(token);
    const piece =
      context.pieces.find(({ pieceId }) => pieceId === token) ??
      context.pieces.find(({ name }) => name !== undefined && lower(name) === key);
    if (piece && !found.includes(piece.pieceId)) found.push(piece.pieceId);
  }
  if (found.length) return found;
  // A name may sit inside the named phrase, as in «the default front sleeve».
  const words = (value: string) => ` ${lower(value).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const phrases = tokens.map(words);
  return context.pieces
    .filter(({ name }) => name && phrases.some((phrase) => phrase.includes(words(name))))
    .map(({ pieceId }) => pieceId);
}

function solverPieces(message: string, context: AssemblyContext) {
  const { panels, triangles } = context;
  if (!panels?.length) return [];
  const vertices: number[] = [];
  const faces = /faces? (\d+)(?: and (\d+))?/i.exec(message);
  if (faces && triangles)
    for (const face of [faces[1], faces[2]]) {
      const triangle = face === undefined ? undefined : triangles[Number(face)];
      if (triangle?.[0] !== undefined) vertices.push(triangle[0]);
    }
  for (const match of message.matchAll(/vertex (\d+)/gi)) vertices.push(Number(match[1]));
  const pieces: string[] = [];
  for (const vertex of vertices) {
    const panel = panels.find(
      ({ vertexStart, vertexCount }) => vertex >= vertexStart && vertex < vertexStart + vertexCount,
    );
    const pieceId = panel && (panel.sourcePieceId ?? panel.id);
    if (pieceId && !pieces.includes(pieceId)) pieces.push(pieceId);
  }
  return pieces;
}

function resolveSeam(message: string, context: AssemblyContext) {
  const seams = context.seams;
  if (!seams?.length) return;
  const named = seams.find(({ name }) => name && message.startsWith(name + '. '));
  if (named) return named.id;
  const numbered = /#(\d+)|operation (\d+)/i.exec(message);
  const operation = numbered && Number(numbered[1] ?? numbered[2]);
  return operation
    ? seams.find(({ operationNumber }) => operationNumber === operation)?.id
    : undefined;
}

function targetOf(message: string, context: AssemblyContext): AssemblyTarget | undefined {
  const seamId = resolveSeam(message, context);
  const fromSolver = solverPieces(message, context);
  const pieceIds = fromSolver.length ? fromSolver : resolvePieces(message, context);
  if (!seamId && !pieceIds.length) return;
  return {
    ...(seamId && { seamId }),
    ...(pieceIds.length && { pieceId: pieceIds[0], pieceIds }),
  };
}

/** Any thrown value as an AssemblyError: typed throws pass through, text is classified. */
export function toAssemblyError(error: unknown, context: AssemblyContext = {}): AssemblyError {
  if (error instanceof AssemblyError) {
    if (error.target?.seamId || error.target?.pieceId || error.target?.markId) return error;
    const target = targetOf(error.message, context);
    return target
      ? new AssemblyError(error.kind, error.message, {
          code: error.code,
          target,
          fixes: error.fixes,
          what: error.what,
          cause: error.cause,
        })
      : error;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'The 3D fitting stopped.';
  const rule = classifyAssemblyMessage(message);
  return new AssemblyError(rule?.kind ?? 'runtime', message, {
    target: targetOf(message, context),
    what: rule?.what,
    fixes: rule?.fixes,
    cause: error instanceof Error ? error : undefined,
  });
}

/** Same problem, same place: a Play failure that repeats a preflight row is not listed twice. */
export function sameAssemblyProblem(a: AssemblyError, b: AssemblyError) {
  return (
    a.kind === b.kind &&
    a.message === b.message &&
    a.target?.seamId === b.target?.seamId &&
    a.target?.pieceId === b.target?.pieceId
  );
}

/** The Play failure repeats listed rows: the same problem, or one row per piece it names. */
export function listedAssemblyProblem(
  problems: readonly AssemblyError[],
  failure: AssemblyError,
): boolean {
  if (problems.some((problem) => sameAssemblyProblem(problem, failure))) return true;
  const pieces = failure.target?.pieceIds ?? [];
  return (
    pieces.length > 0 &&
    !failure.target?.seamId &&
    pieces.every((pieceId) =>
      problems.some(
        ({ kind, what, target }) =>
          kind === failure.kind && what === failure.what && target?.pieceIds?.includes(pieceId),
      ),
    )
  );
}

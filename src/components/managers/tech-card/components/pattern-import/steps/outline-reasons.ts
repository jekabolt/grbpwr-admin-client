import type { PieceCandidate } from 'lib/pattern-import/types';

/** A refusal in a row's few words; the whole of REFUSED is the row's title. */
export const REFUSED_SHORT: Record<NonNullable<PieceCandidate['gradeRefusal']>, string> = {
  'sizes-not-distinguished': 'sizes drawn alike',
  'size-count': 'size count open',
  'grade-ambiguous': 'two size layouts fit',
};

export const guardLabels = {
  corner_miss: 'missed corner',
  corner_over: 'corner overshoot',
  corner_blind: 'unsupported corner side',
  jump: 'on another size',
  own: 'missing size ink',
  spur: 'sharp turns',
  jog: 'sideways step',
};

/** Explain the first documented reason that this size could not be reconstructed. */
export function leakReason(c: PieceCandidate): string {
  const why = c.gradeHint?.refusals[0] ?? c.gradeTryWhy?.[0];
  if (why === 'not-bracketed')
    return 'Reconstruction needs a confirmed smaller and larger outline for this piece.';
  if (why?.startsWith('E1'))
    return 'Too little of the outline could be traced to lines for this size.';
  if (why?.startsWith('E2'))
    return 'The lines for this size leave an unsupported stretch at the gap.';
  return 'The lines on the sheet could not confirm a closed cut for this size.';
}

export function outlineReason(c: PieceCandidate): string {
  if (c.operatorCorner) return 'Operator confirmed';
  if (c.hole) return 'Cut meets a missing page';
  switch (c.outcome) {
    case 'refused':
      return c.gradeRefusal ? REFUSED_SHORT[c.gradeRefusal] : 'Size outline unresolved';
    case 'leak':
      return 'Fill escapes the piece';
    case 'merged':
      return 'Fill contains multiple pieces';
    case 'tiny':
      return 'Filled area is too small';
    case 'closed':
      return c.guard?.status === 'not-judged'
        ? 'Size stroke unverified'
        : 'Outer contour needs review';
  }
}

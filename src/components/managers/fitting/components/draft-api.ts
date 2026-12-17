import { adminService } from 'api/api';
import { errorInfoReason } from 'components/managers/tech-card/components/design/generation/refusal';

import { DraftEdit } from './workspace';

export async function draftFittingEdits(fittingId: number, note: string): Promise<DraftEdit[]> {
  const response = await adminService.DraftFittingEdits({ fittingId, note });
  return (response.edits ?? []).map((edit) => ({
    note: edit.note ?? '',
    target: edit.target ?? '',
  }));
}

/** The two short fitting words for an AI draft failure. */
export function fittingDraftFailure(error: unknown): 'not connected' | 'not drafted' {
  return errorInfoReason(error) === 'AI_NOT_CONFIGURED' ? 'not connected' : 'not drafted';
}

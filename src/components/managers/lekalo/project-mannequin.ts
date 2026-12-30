import type { PatternProject } from 'api/proto-http/admin';
import { withProjectMannequin } from './export-project';
import type { MannequinChoice } from './mannequin-sizes';
import {
  getPatternProjectArchive,
  PatternProjectConflictError,
  savePatternProjectArchive,
  type PatternProjectService,
} from './project-store';

const ATTEMPTS = 3;

/**
 * Puts the picked model into the saved project and leaves everything else in it as it was saved.
 * The newest revision is the one changed, so a choice never undoes somebody else's work; `before` is
 * that revision, for a caller who has an older one open.
 */
export async function savePatternProjectMannequin(
  service: Pick<PatternProjectService, 'GetPatternProject' | 'SavePatternProject'>,
  projectId: string,
  mannequin: MannequinChoice,
): Promise<{ before: PatternProject; saved: PatternProject }> {
  for (let attempt = 1; ; attempt += 1) {
    const stored = await getPatternProjectArchive(service, projectId);
    try {
      const saved = await savePatternProjectArchive(service, {
        archive: await withProjectMannequin(stored.archive, mannequin),
        title: stored.project.title ?? '',
        project: stored.project,
      });
      return { before: stored.project, saved };
    } catch (error) {
      if (!(error instanceof PatternProjectConflictError) || attempt === ATTEMPTS) throw error;
    }
  }
}

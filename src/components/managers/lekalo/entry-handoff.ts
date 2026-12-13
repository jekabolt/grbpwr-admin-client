import type { PatternProject } from 'api/proto-http/admin';
import type { LekaloSeamSync } from './tech-card-seams';

export type LekaloTechCardEntry = {
  techCardId: number;
  cardName: string;
  scopeKey: string;
  slotLabel: string;
  targetRowId?: string;
  sourceUrl?: string;
  sourceName?: string;
  sourceUploadedAt?: string;
  project?: PatternProject;
  openSource: boolean;
};

export type LekaloDone = {
  techCardId: number;
  scopeKey: string;
  targetRowId?: string;
  file: File;
  project: PatternProject;
  seamSync: LekaloSeamSync;
};

const imports = new Map<string, File>();
const completions = new Map<string, LekaloDone>();

function handoffId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export function stageLekaloImport(file: File): string {
  const id = handoffId();
  imports.set(id, file);
  return id;
}

export function takeLekaloImport(id: string): File | undefined {
  const file = imports.get(id);
  imports.delete(id);
  return file;
}

export function stageLekaloDone(done: LekaloDone): string {
  const id = handoffId();
  completions.set(id, done);
  return id;
}

export function takeLekaloDone(id: string): LekaloDone | undefined {
  const done = completions.get(id);
  completions.delete(id);
  return done;
}

export function lekaloEntrySearch(entry: LekaloTechCardEntry): string {
  const params = new URLSearchParams({
    techCard: String(entry.techCardId),
    cardName: entry.cardName,
    slot: entry.scopeKey,
    slotLabel: entry.slotLabel,
  });
  if (entry.targetRowId) params.set('target', entry.targetRowId);
  if (entry.sourceUrl) params.set('source', entry.sourceUrl);
  if (entry.sourceName) params.set('sourceName', entry.sourceName);
  if (entry.sourceUploadedAt) params.set('sourceAt', entry.sourceUploadedAt);
  if (entry.project?.id) params.set('project', entry.project.id);
  if (entry.project?.lockVersion != null)
    params.set('projectLock', String(entry.project.lockVersion));
  if (entry.project?.title) params.set('projectTitle', entry.project.title);
  if (entry.openSource) params.set('openSource', '1');
  return params.toString();
}

export function readLekaloTechCardEntry(params: URLSearchParams): LekaloTechCardEntry | undefined {
  const techCardId = Number(params.get('techCard'));
  const scopeKey = params.get('slot') ?? '';
  if (!Number.isInteger(techCardId) || techCardId <= 0 || !scopeKey) return undefined;
  const projectId = params.get('project') ?? '';
  const projectLock = Number(params.get('projectLock'));
  const project: PatternProject | undefined = projectId
    ? {
        id: projectId,
        title: params.get('projectTitle') ?? undefined,
        techCardId,
        lockVersion: Number.isFinite(projectLock) ? projectLock : 0,
        format: undefined,
        payloadSha256: undefined,
        payloadSize: undefined,
        currentRevision: undefined,
        createdBy: undefined,
        createdAt: undefined,
        updatedBy: undefined,
        updatedAt: undefined,
      }
    : undefined;
  return {
    techCardId,
    cardName: params.get('cardName') ?? 'tech card',
    scopeKey,
    slotLabel: params.get('slotLabel') ?? 'pattern',
    targetRowId: params.get('target') ?? undefined,
    sourceUrl: params.get('source') ?? undefined,
    sourceName: params.get('sourceName') ?? undefined,
    sourceUploadedAt: params.get('sourceAt') ?? undefined,
    project,
    openSource: params.get('openSource') === '1',
  };
}

import type { PatternProject } from 'api/proto-http/admin';
import type { DraftScopeTarget } from 'lib/pattern-import/types';
import type { LekaloSeamSync } from './tech-card-seams';
import type { LekaloFoldSync } from './tech-card-folds';

export type LekaloTechCardEntry = {
  techCardId: number;
  cardName: string;
  scopeKey: string;
  fabricPurpose: string;
  bomLineKey: string;
  isInterlining: boolean;
  sections?: string[];
  slotLabel: string;
  targetRowId?: string;
  sourceUrl?: string;
  sourceName?: string;
  sourceVersion?: number;
  sourceUploadedAt?: string;
  project?: PatternProject;
  openSource: boolean;
};

export type LekaloDone = {
  techCardId: number;
  scopeKey: string;
  targetRowId?: string;
  sourceUrl?: string;
  sourceVersion?: number;
  file: File;
  project: PatternProject;
  seamSync: LekaloSeamSync;
  foldSync: LekaloFoldSync;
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

export function takeLekaloDone(id: string, cardId?: number): LekaloDone | undefined {
  const done = completions.get(id);
  if (cardId != null && done?.techCardId !== cardId) return;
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
  if (entry.fabricPurpose) params.set('purpose', entry.fabricPurpose);
  if (entry.bomLineKey) params.set('bomLine', entry.bomLineKey);
  if (entry.isInterlining) params.set('interlining', '1');
  if (entry.sections?.length) params.set('sections', entry.sections.join(','));
  if (entry.targetRowId) params.set('target', entry.targetRowId);
  if (entry.sourceUrl) params.set('source', entry.sourceUrl);
  if (entry.sourceName) params.set('sourceName', entry.sourceName);
  if (entry.sourceVersion != null) params.set('sourceVersion', String(entry.sourceVersion));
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
  const explicitPurpose = params.get('purpose') ?? '';
  const purposeFallback = scopeKey.startsWith('TECH_CARD_BOM_PURPOSE_') ? scopeKey : '';
  const fabricPurpose = explicitPurpose || purposeFallback;
  const projectId = params.get('project') ?? '';
  const projectLock = Number(params.get('projectLock'));
  const sourceVersion = Number(params.get('sourceVersion'));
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
    fabricPurpose,
    bomLineKey: params.get('bomLine') ?? (fabricPurpose ? '' : scopeKey),
    isInterlining: params.get('interlining') === '1',
    sections: (params.get('sections') ?? '').split(',').filter(Boolean),
    slotLabel: params.get('slotLabel') ?? 'pattern',
    targetRowId: params.get('target') ?? undefined,
    sourceUrl: params.get('source') ?? undefined,
    sourceName: params.get('sourceName') ?? undefined,
    sourceVersion:
      Number.isSafeInteger(sourceVersion) && sourceVersion > 0 ? sourceVersion : undefined,
    sourceUploadedAt: params.get('sourceAt') ?? undefined,
    project,
    openSource: params.get('openSource') === '1',
  };
}

export function lekaloEntryScope(entry: LekaloTechCardEntry): DraftScopeTarget {
  return {
    scopeKey: entry.scopeKey,
    fabricPurpose: entry.fabricPurpose,
    bomLineKey: entry.bomLineKey,
    label: entry.slotLabel,
    isInterlining: entry.isInterlining,
    ...(entry.sections?.length ? { sections: entry.sections } : {}),
  };
}

export function lekaloDoneFileName(entry: LekaloTechCardEntry): string {
  const current = entry.sourceName?.trim();
  if (current) return /\.dxf$/i.test(current) ? current : `${current}.dxf`;
  const stem = `${entry.cardName.trim() || 'tech card'} ${entry.slotLabel.trim() || 'pattern'}`
    .replace(/[^\x20-\uFFFF]|[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${stem || 'pattern'}.dxf`;
}

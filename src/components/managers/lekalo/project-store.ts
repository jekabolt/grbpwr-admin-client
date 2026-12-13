import type {
  AdminService,
  AttachPatternProjectRequest,
  AttachPatternProjectResponse,
  GetPatternProjectRequest,
  GetPatternProjectResponse,
  ListPatternProjectsRequest,
  ListPatternProjectsResponse,
  PatternProject,
  SavePatternProjectRequest,
  SavePatternProjectResponse,
} from 'api/proto-http/admin';
import { sha256Hex } from 'lib/features/sha256';

export const SHIRT_PROJECT_FORMAT = 'lekalo-shirt-project/1';
export const patternProjectKeys = { all: ['pattern-projects'] as const };

export type PatternProjectService = Pick<
  AdminService,
  'ListPatternProjects' | 'GetPatternProject' | 'SavePatternProject' | 'AttachPatternProject'
>;

const BASE64_BYTES = 24_576;
const BASE64_CHARS = 32_768;
const TITLE_SUFFIX = / · #[0-9a-f]{8}$/;

export class PatternProjectConflictError extends Error {
  constructor() {
    super('project changed');
    this.name = 'PatternProjectConflictError';
  }
}

export function isPatternProjectConflict(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const tagged = error as Error & { status?: number; code?: number | string };
  return (
    tagged.status === 409 ||
    tagged.code === 10 ||
    tagged.code === 'ABORTED' ||
    /aborted|lock.?version|project changed/i.test(tagged.message)
  );
}

export function bytesToBase64(bytes: Uint8Array): string {
  let encoded = '';
  for (let offset = 0; offset < bytes.byteLength; offset += BASE64_BYTES) {
    const chunk = bytes.subarray(offset, Math.min(offset + BASE64_BYTES, bytes.byteLength));
    encoded += btoa(String.fromCharCode(...chunk));
  }
  return encoded;
}

export function base64ToBytes(encoded: string): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (let offset = 0; offset < encoded.length; offset += BASE64_CHARS) {
    const binary = atob(encoded.slice(offset, Math.min(offset + BASE64_CHARS, encoded.length)));
    const chunk = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      chunk[index] = binary.charCodeAt(index);
    }
    chunks.push(chunk);
    length += chunk.byteLength;
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function patternProjectSha256(blob: Blob): Promise<string> {
  const digest = await sha256Hex(blob);
  if (!digest) throw new Error('sha failed');
  return digest;
}

function requireProject(project: PatternProject | undefined): PatternProject {
  if (!project?.id) throw new Error('project missing');
  return project;
}

export async function listPatternProjects(
  service: Pick<PatternProjectService, 'ListPatternProjects'>,
  request: Partial<ListPatternProjectsRequest> = {},
): Promise<PatternProject[]> {
  const response: ListPatternProjectsResponse = await service.ListPatternProjects({
    techCardId: request.techCardId ?? 0,
    limit: request.limit ?? 20,
    offset: request.offset ?? 0,
  });
  return response.projects ?? [];
}

export async function getPatternProjectArchive(
  service: Pick<PatternProjectService, 'GetPatternProject'>,
  id: string,
): Promise<{ project: PatternProject; archive: File }> {
  const request: GetPatternProjectRequest = { id, revision: 0 };
  const response: GetPatternProjectResponse = await service.GetPatternProject(request);
  const project = requireProject(response.project);
  if (!response.payload) throw new Error('project empty');
  const bytes = base64ToBytes(response.payload);
  return {
    project,
    archive: new File([bytes.slice().buffer], `${displayPatternProjectTitle(project.title)}.zip`, {
      type: 'application/zip',
    }),
  };
}

export async function savePatternProjectArchive(
  service: Pick<PatternProjectService, 'SavePatternProject'>,
  input: {
    archive: Blob;
    title: string;
    project?: PatternProject;
    techCardId?: number;
  },
): Promise<PatternProject> {
  const payload = bytesToBase64(new Uint8Array(await input.archive.arrayBuffer()));
  const request: SavePatternProjectRequest = {
    projectId: input.project?.id ?? '',
    title: input.title.trim() || 'untitled',
    techCardId: input.techCardId ?? input.project?.techCardId ?? 0,
    format: SHIRT_PROJECT_FORMAT,
    payload,
    payloadSha256: await patternProjectSha256(input.archive),
    expectedLockVersion: input.project?.lockVersion ?? 0,
  };
  try {
    const response: SavePatternProjectResponse = await service.SavePatternProject(request);
    return requireProject(response.project);
  } catch (error) {
    if (isPatternProjectConflict(error)) throw new PatternProjectConflictError();
    throw error;
  }
}

export async function attachPatternProject(
  service: Pick<PatternProjectService, 'AttachPatternProject'>,
  project: PatternProject,
  techCardId: number,
): Promise<PatternProject> {
  const request: AttachPatternProjectRequest = {
    projectId: project.id ?? '',
    techCardId,
    expectedLockVersion: project.lockVersion ?? 0,
  };
  try {
    const response: AttachPatternProjectResponse = await service.AttachPatternProject(request);
    return requireProject(response.project);
  } catch (error) {
    if (isPatternProjectConflict(error)) throw new PatternProjectConflictError();
    throw error;
  }
}

function shortScopeHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function patternProjectScopeSuffix(scopeKey: string): string {
  return ` · #${shortScopeHash(scopeKey)}`;
}

export function techCardPatternProjectTitle(
  cardName: string,
  slotLabel: string,
  scopeKey: string,
): string {
  const suffix = patternProjectScopeSuffix(scopeKey);
  const base = `${cardName.trim() || 'tech card'} · ${slotLabel.trim() || 'pattern'}`;
  return `${base.slice(0, Math.max(1, 255 - suffix.length)).trimEnd()}${suffix}`;
}

export function displayPatternProjectTitle(title: string | undefined): string {
  return (title ?? 'untitled').replace(TITLE_SUFFIX, '');
}

export function patternProjectForScope(
  projects: readonly PatternProject[],
  scopeKey: string,
): PatternProject | undefined {
  const suffix = patternProjectScopeSuffix(scopeKey);
  return projects.find((project) => project.title?.endsWith(suffix));
}

export function patternProjectIsNewer(
  project: PatternProject | undefined,
  slotUploadedAt: string | undefined,
): boolean {
  if (!project) return false;
  if (!slotUploadedAt) return true;
  const projectTime = Date.parse(project.updatedAt ?? '');
  const slotTime = Date.parse(slotUploadedAt);
  return Number.isFinite(projectTime) && (!Number.isFinite(slotTime) || projectTime > slotTime);
}

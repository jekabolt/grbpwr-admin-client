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
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';

export const SHIRT_PROJECT_FORMAT = 'lekalo-shirt-project/1';
export const patternProjectKeys = { all: ['pattern-projects'] as const };

export type PatternProjectService = Pick<
  AdminService,
  'ListPatternProjects' | 'GetPatternProject' | 'SavePatternProject' | 'AttachPatternProject'
>;

const BASE64_BYTES = 24_576;
const BASE64_CHARS = 32_768;
const SCOPE_SUFFIX = / · #[0-9a-f]{8}$/;
const SOURCE_SUFFIX = / · @(\S+)(?= · #[0-9a-f]{8}$)/;
const TITLE_SUFFIX = /(?: · @\S+)? · #[0-9a-f]{8}$/;

export type PatternProjectSource = Readonly<{
  patternId?: string;
  version?: number;
  url?: string;
}>;

export type PatternProjectOpenTarget = 'project' | 'source';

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
  return sha256Hex(blob);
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
  if (
    project.id !== id ||
    (response.revision?.revision != null &&
      project.currentRevision != null &&
      Number(response.revision.revision) !== Number(project.currentRevision))
  ) {
    throw new PatternProjectConflictError();
  }
  const digest = await sha256Hex(bytes);
  for (const meta of [response.revision, project]) {
    if (
      (meta?.payloadSize != null && Number(meta.payloadSize) !== bytes.length) ||
      (meta?.payloadSha256 && meta.payloadSha256 !== digest)
    ) {
      throw Error('The saved project is incomplete. Reload the project.');
    }
  }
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
  // Same limit as the admin service. Refuse before copying the ZIP into base64 on mobile.
  if (input.archive.size > 48 * 1024 * 1024)
    throw Error('Project exceeds 48 MiB. Keep a local ZIP.');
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
    const saved = requireProject(response.project);
    if (
      (input.project?.id && saved.id !== input.project.id) ||
      (saved.payloadSha256 && saved.payloadSha256 !== request.payloadSha256) ||
      (saved.payloadSize != null && Number(saved.payloadSize) !== input.archive.size)
    )
      throw new PatternProjectConflictError();
    return saved;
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

function patternProjectVersionToken(source: PatternProjectSource | undefined): string | undefined {
  const patternId = source?.patternId?.trim();
  const version = source?.version;
  if (patternId && Number.isSafeInteger(version) && (version ?? 0) > 0) {
    const encoded = encodeURIComponent(patternId);
    const storedId = encoded.length <= 96 ? encoded : `#${shortScopeHash(patternId)}`;
    return `p=${storedId}&v=${version}`;
  }
  return undefined;
}

function patternProjectUrlToken(source: PatternProjectSource | undefined): string | undefined {
  const url = source?.url?.trim();
  return url ? `u=${shortScopeHash(url)}` : undefined;
}

function patternProjectSourceToken(source: PatternProjectSource | undefined): string | undefined {
  return patternProjectVersionToken(source) ?? patternProjectUrlToken(source);
}

function patternProjectSourceSuffix(source: PatternProjectSource | undefined): string {
  const token = patternProjectSourceToken(source);
  return token ? ` · @${token}` : '';
}

export function patternProjectTitleWithSource(
  title: string | undefined,
  source: PatternProjectSource | undefined,
): string {
  const current = title?.trim() || 'untitled';
  const scope = current.match(SCOPE_SUFFIX)?.[0];
  if (!scope) return current;
  const sourceSuffix = patternProjectSourceSuffix(source);
  const base = current.slice(0, -scope.length).replace(/ · @\S+$/, '');
  const metadata = `${sourceSuffix}${scope}`;
  return `${base.slice(0, Math.max(1, 255 - metadata.length)).trimEnd()}${metadata}`;
}

export function patternProjectOpenTarget(
  project: PatternProject | undefined,
  source: PatternProjectSource | undefined,
): PatternProjectOpenTarget {
  if (!project) return 'source';
  const recorded = project.title?.match(SOURCE_SUFFIX)?.[1];
  const expected = recorded?.startsWith('u=')
    ? patternProjectUrlToken(source)
    : patternProjectVersionToken(source);
  return expected && recorded === expected ? 'project' : 'source';
}

export function techCardPatternProjectTitle(
  cardName: string,
  slotLabel: string,
  scopeKey: string,
  source?: PatternProjectSource,
): string {
  const suffix = patternProjectScopeSuffix(scopeKey);
  const base = `${cardName.trim() || 'tech card'} · ${slotLabel.trim() || 'pattern'}`;
  const title = `${base.slice(0, Math.max(1, 255 - suffix.length)).trimEnd()}${suffix}`;
  return patternProjectTitleWithSource(title, source);
}

export function displayPatternProjectTitle(title: string | undefined): string {
  return (title ?? 'untitled').replace(TITLE_SUFFIX, '');
}

export function patternProjectForScope(
  projects: readonly PatternProject[],
  scopeKey: string,
  source?: PatternProjectSource,
): PatternProject | undefined {
  const suffix = patternProjectScopeSuffix(scopeKey);
  const scoped = projects.filter((project) => project.title?.endsWith(suffix));
  return (
    (source
      ? scoped.find((project) => patternProjectOpenTarget(project, source) === 'project')
      : undefined) ?? scoped[0]
  );
}

export async function requireCurrentProject(
  service: Pick<PatternProjectService, 'GetPatternProject'>,
  project: PatternProject,
) {
  const stored = await getPatternProjectArchive(service, project.id ?? '');
  if (
    !project.lockVersion ||
    stored.project.lockVersion !== project.lockVersion ||
    stored.project.currentRevision !== project.currentRevision ||
    stored.project.id !== project.id ||
    (project.payloadSha256 && project.payloadSha256 !== stored.project.payloadSha256)
  )
    throw new PatternProjectConflictError();
  return stored;
}

export async function bindPatternProjectSource(
  service: Pick<PatternProjectService, 'GetPatternProject' | 'SavePatternProject'>,
  project: PatternProject,
  source: PatternProjectSource,
): Promise<PatternProject> {
  const title = patternProjectTitleWithSource(project.title, source);
  if (title === project.title) return project;
  const stored = await requireCurrentProject(service, project);
  return savePatternProjectArchive(service, {
    archive: stored.archive,
    title,
    project: stored.project,
  });
}

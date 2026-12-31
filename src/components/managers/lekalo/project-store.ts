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

export function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  // The entire ZIP can reach 48 MiB. Keep a single result buffer and one
  // decoded chunk, including during recovery on memory-constrained devices.
  const source = encoded.replace(/[\t\n\f\r ]/g, '');
  const padding = source.endsWith('==') ? 2 : source.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(Math.floor((source.length * 3) / 4) - padding);
  let length = 0;
  for (let offset = 0; offset < source.length; offset += BASE64_CHARS) {
    const binary = atob(source.slice(offset, offset + BASE64_CHARS));
    for (let i = 0; i < binary.length; i++) bytes[length++] = binary.charCodeAt(i);
  }
  if (length !== bytes.length) throw Error('Incomplete project archive.');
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
  const { project, bytes } = await readProject(service, id);
  return {
    project,
    archive: new File([bytes.buffer], `${displayPatternProjectTitle(project.title)}.zip`, {
      type: 'application/zip',
    }),
  };
}

async function readProject(service: Pick<PatternProjectService, 'GetPatternProject'>, id: string) {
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
  return { project, bytes, digest };
}

export function uncertainWrite(reason: unknown) {
  if (!(reason instanceof Error) || reason.name === 'AbortError') return false;
  const status = (reason as Error & { status?: number }).status;
  if (status !== undefined) return status === 408 || status >= 500;
  return (
    reason instanceof TypeError ||
    reason instanceof SyntaxError ||
    reason.name === 'TimeoutError' ||
    /network|offline|timeout|load failed|failed to fetch/i.test(reason.message)
  );
}

// The server accepts 26 base32 characters. Reserve a fresh key for a first
// save before the network call so recovery can address that exact project.
export function newProjectId() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  // Match the server's 128-bit base32 IDs. The last symbol has two padding bits.
  return Array.from(
    crypto.getRandomValues(new Uint8Array(26)),
    (n, i) => alphabet[n & (i === 25 ? 28 : 31)],
  ).join('');
}

export async function savePatternProjectArchive(
  service: Pick<PatternProjectService, 'SavePatternProject'> &
    Partial<Pick<PatternProjectService, 'GetPatternProject'>>,
  input: {
    archive: Blob;
    creationId?: string;
    title: string;
    project?: PatternProject;
    techCardId?: number;
  },
): Promise<PatternProject> {
  // Same limit as the admin service. Refuse before copying the ZIP into base64 on mobile.
  if (input.archive.size > 48 * 1024 * 1024)
    throw Error('Project exceeds 48 MiB. Keep a local ZIP.');
  const bytes = new Uint8Array(await input.archive.arrayBuffer());
  const request: SavePatternProjectRequest = {
    projectId: input.project?.id ?? '',
    creationId: input.project?.id ? undefined : input.creationId,
    title: input.title.trim() || 'untitled',
    techCardId: input.techCardId ?? input.project?.techCardId ?? 0,
    format: SHIRT_PROJECT_FORMAT,
    payload: bytesToBase64(bytes),
    payloadSha256: await sha256Hex(bytes),
    expectedLockVersion: input.project?.lockVersion ?? 0,
  };
  try {
    const response: SavePatternProjectResponse = await service.SavePatternProject(request);
    const saved = requireProject(response.project);
    // A keyed creation is an acknowledgement of this exact first revision.
    // A mismatched receipt must leave the local ZIP available for recovery.
    if (
      request.creationId &&
      (saved.id !== request.creationId ||
        Number(saved.currentRevision) !== 1 ||
        Number(saved.lockVersion) !== 1 ||
        saved.title !== request.title ||
        saved.format !== request.format ||
        Number(saved.techCardId ?? 0) !== Number(request.techCardId) ||
        saved.payloadSha256 !== request.payloadSha256 ||
        Number(saved.payloadSize) !== bytes.length)
    )
      throw new PatternProjectConflictError();
    if (
      (input.project?.id && saved.id !== input.project.id) ||
      (input.project?.lockVersion != null &&
        saved.lockVersion != null &&
        Number(saved.lockVersion) !== Number(input.project.lockVersion) + 1) ||
      (input.project?.currentRevision != null &&
        saved.currentRevision != null &&
        Number(saved.currentRevision) !== Number(input.project.currentRevision) + 1) ||
      (saved.payloadSha256 && saved.payloadSha256 !== request.payloadSha256) ||
      (saved.payloadSize != null && Number(saved.payloadSize) !== input.archive.size)
    )
      throw new PatternProjectConflictError();
    return saved;
  } catch (error) {
    if (isPatternProjectConflict(error)) throw new PatternProjectConflictError();
    // A dropped reply is ambiguous. Never retry a write, or guess the id of a new project.
    // Read the latest revision once and verify the actual ZIP as well as both counters.
    const before = input.project;
    if (
      !before?.id ||
      !before.lockVersion ||
      !before.currentRevision ||
      !service.GetPatternProject ||
      !uncertainWrite(error)
    )
      throw error;
    const latest = await readProject(
      { GetPatternProject: service.GetPatternProject.bind(service) },
      before.id,
    ).catch((reason) => {
      if (isPatternProjectConflict(reason)) throw reason;
      throw error;
    });
    const saved = latest.project;
    if (Number(saved.lockVersion) === Number(before.lockVersion)) throw error;
    if (
      Number(saved.lockVersion) !== Number(before.lockVersion) + 1 ||
      Number(saved.currentRevision) !== Number(before.currentRevision) + 1 ||
      saved.title !== request.title ||
      saved.format !== request.format ||
      Number(saved.techCardId ?? 0) !== Number(request.techCardId) ||
      latest.digest !== request.payloadSha256 ||
      latest.bytes.length !== input.archive.size
    )
      throw new PatternProjectConflictError();
    return saved;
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

import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  createAdminServiceClient,
  type PatternProject,
  type SavePatternProjectRequest,
} from 'api/proto-http/admin';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { it, expect } from 'vitest';
import {
  getPatternProjectArchive,
  savePatternProjectArchive,
  PatternProjectConflictError,
} from './project-store';

it('reads back an acknowledged-on-server save after a dropped HTTP reply, without duplicating a revision', async () => {
  const calls: string[] = [];
  let live = { id: 'p1', currentRevision: 4, lockVersion: 7 } as PatternProject;
  let payload = '';
  const server = createServer(async (req, res) => {
    calls.push(req.method + ' ' + req.url);
    if (req.method === 'POST' && req.url === '/api/admin/pattern-project/save') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const write = JSON.parse(body) as SavePatternProjectRequest;
      if (write.projectId !== live.id || write.expectedLockVersion !== live.lockVersion) {
        res.writeHead(409).end();
        return;
      }
      payload = write.payload!;
      live = {
        ...live,
        title: write.title,
        format: write.format,
        currentRevision: live.currentRevision! + 1,
        lockVersion: live.lockVersion! + 1,
        payloadSha256: write.payloadSha256,
        payloadSize: Buffer.from(payload, 'base64').length,
      };
      if (live.currentRevision === 5) res.destroy();
      else res.end(JSON.stringify({ project: live }));
    } else if (req.method === 'GET' && req.url === '/api/admin/pattern-project/p1') {
      res.end(
        JSON.stringify({ project: live, payload, revision: { revision: live.currentRevision } }),
      );
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing test port');
    const client = createAdminServiceClient(async ({ path, method, body }) => {
      const response = await fetch('http://127.0.0.1:' + address.port + '/' + path, {
        method,
        body,
      });
      if (!response.ok) throw Object.assign(Error('rejected'), { status: response.status });
      return response.json();
    });
    const archive = (value: string) =>
      new Blob([new Uint8Array(zipSync({ 'contour.json': strToU8(value) }))]);
    const old = live;
    const project = await savePatternProjectArchive(client, {
      archive: archive('first'),
      title: 'shirt',
      project: old,
    });
    expect(project.lockVersion).toBe(8);
    expect(project.currentRevision).toBe(5);
    expect(calls).toEqual([
      'POST /api/admin/pattern-project/save',
      'GET /api/admin/pattern-project/p1',
    ]);
    await expect(
      savePatternProjectArchive(client, {
        archive: archive('stale'),
        title: 'shirt',
        project: old,
      }),
    ).rejects.toBeInstanceOf(PatternProjectConflictError);
    expect(calls).toHaveLength(3);
    const saved = await savePatternProjectArchive(client, {
      archive: archive('second'),
      title: 'shirt',
      project,
    });
    const reopened = await getPatternProjectArchive(client, 'p1');
    expect(reopened.project).toEqual(saved);
    expect(saved.currentRevision).toBe(6);
    expect(
      strFromU8(unzipSync(new Uint8Array(await reopened.archive.arrayBuffer()))['contour.json']!),
    ).toBe('second');
    expect(calls).toHaveLength(5);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

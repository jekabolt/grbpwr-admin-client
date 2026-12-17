import { expect, it } from 'vitest';
import search from './vendor/cloth-gpu/shaders/selfcontact.wgsl?raw';
import vbd from './vendor/cloth-gpu/shaders/vbd.wgsl?raw';
import { sewingEdges, edgeResponse, edgeSearch } from './sewing-edges';
import { sewingContacts, orderedContacts, contactPositions } from './pre-fold-contacts';

const panels = [
  { id: 'a', vertexStart: 0, vertexCount: 4 },
  { id: 'b', vertexStart: 4, vertexCount: 3 },
];
const groups = [{ a: ['a'], b: ['b'] }];
it('indexes the common edge once and skips the opposite material', () => {
  const tris = [0, 1, 2, 2, 1, 3, 4, 5, 6];
  const rows = sewingEdges(7, tris, panels, groups);
  expect([...rows.slice(0, 8)]).toEqual([8, 10, 12, 13, 13, 13, 13, 13]);
  expect([...rows.slice(8)]).toEqual([1, 2, 2, 3, 3]);
  expect(sewingEdges(7, tris.slice().reverse(), panels, groups)).toEqual(rows);
});
it('searches after the face pass and reserves occupied support slots', () => {
  const shader = edgeSearch(orderedContacts(sewingContacts(search, panels, [], 0, groups)));
  expect(shader.indexOf('let edge=closest_edge(')).toBeGreaterThan(
    shader.indexOf('terms[slot+k]=term;'),
  );
  expect(shader).toContain(
    'find.grid!=0u && find.reach>find.gap && near[find.n]<arrayLength(&near)',
  );
  expect(shader).toContain('best[k-1u]<find.gap*find.gap');
  expect(shader).toContain('sewing_pair(v,face.x)');
  expect(shader).toContain('vec4f(1.0-s,s,t-1.0,-t)');
  expect(() => edgeSearch(orderedContacts(search))).toThrow('missing sewing pair search');
});
it('uses the same signed gap for local energy and gradient', () => {
  const shader = edgeResponse(contactPositions(vbd));
  const body = shader.slice(shader.indexOf('fn self_eval('), shader.indexOf('fn term_word('));
  expect(body).toContain('depth=t.a.x-dot(offset,t.c.xyz)');
  expect(body).toContain('r.g=-t.a.y*depth*w*t.c.xyz;');
  expect(body.indexOf('t.info.y==2u')).toBeLessThan(body.indexOf('let l=layer_gap(t,x);'));
});

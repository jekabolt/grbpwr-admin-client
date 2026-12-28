import { expect, it } from 'vitest';
import { localTeamOrigin } from './dev-team-origin';

const beta = 'https://api.beta.lekalo.studio';
const root = 'beta.lekalo.studio';
const team = 'grbpwr';
const headers = {
  host: 'localhost:4040',
  origin: 'http://localhost:4040',
  'sec-fetch-site': 'same-origin',
  'grpc-metadata-x-team': 'grbpwr',
};
const request = { headers, socket: { remoteAddress: '127.0.0.1' } };

it('maps a local same-origin team request to its configured beta workspace', () => {
  expect(localTeamOrigin(beta, root, team, request)).toBe('https://' + root);
});

it.each([
  { origin: 'https://other.invalid' },
  { origin: undefined },
  { 'grpc-metadata-x-team': undefined },
  { 'sec-fetch-site': undefined },
  { 'sec-fetch-site': 'cross-site' },
  { 'grpc-metadata-x-team': 'another' },
  { host: 'other.invalid:4040', origin: 'http://other.invalid:4040' },
])('leaves unrelated browser requests alone (%o)', (overrides) => {
  expect(
    localTeamOrigin(beta, root, team, { ...request, headers: { ...headers, ...overrides } }),
  ).toBeUndefined();
});

it('does not apply outside loopback, to production, or to an unconfigured team', () => {
  expect(
    localTeamOrigin(beta, root, team, { ...request, socket: { remoteAddress: '192.0.2.1' } }),
  ).toBeUndefined();
  expect(localTeamOrigin('https://api.lekalo.studio', root, team, request)).toBeUndefined();
  expect(localTeamOrigin(beta, root, undefined, request)).toBeUndefined();
});

it.each([
  'localhost',
  undefined,
  'lekalo.studio',
  'console.beta.lekalo.studio',
  'grbpwr.beta.lekalo.studio',
])('requires the configured beta root (%s)', (host) => {
  expect(localTeamOrigin(beta, host, team, request)).toBeUndefined();
});

it.each(['console', 'bad--name', 'other.team', ''])(
  'rejects invalid workspace addresses even when the header matches (%s)',
  (slug) => {
    expect(
      localTeamOrigin(beta, root, slug, {
        ...request,
        headers: { ...headers, 'grpc-metadata-x-team': slug },
      }),
    ).toBeUndefined();
  },
);

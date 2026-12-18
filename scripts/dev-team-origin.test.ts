import { expect, it } from 'vitest';
import { localTeamOrigin } from './dev-team-origin';

const beta = 'https://api.beta.lekalo.studio';
const team = 'grbpwr.beta.lekalo.studio';
const headers = {
  host: 'localhost:4040',
  origin: 'http://localhost:4040',
  'sec-fetch-site': 'same-origin',
  'grpc-metadata-x-team': 'grbpwr',
};
const request = { headers, socket: { remoteAddress: '127.0.0.1' } };

it('maps a local same-origin team request to its configured beta workspace', () => {
  expect(localTeamOrigin(beta, team, request)).toBe('https://' + team);
});

it.each([
  { origin: 'https://other.invalid' },
  { origin: undefined },
  { 'sec-fetch-site': 'cross-site' },
  { 'grpc-metadata-x-team': 'another' },
  { host: 'other.invalid:4040', origin: 'http://other.invalid:4040' },
])('leaves unrelated browser requests alone (%o)', (overrides) => {
  expect(
    localTeamOrigin(beta, team, { ...request, headers: { ...headers, ...overrides } }),
  ).toBeUndefined();
});

it('does not apply outside loopback, to production, or to an unconfigured team', () => {
  expect(
    localTeamOrigin(beta, team, { ...request, socket: { remoteAddress: '192.0.2.1' } }),
  ).toBeUndefined();
  expect(localTeamOrigin('https://api.lekalo.studio', team, request)).toBeUndefined();
  expect(localTeamOrigin(beta, undefined, request)).toBeUndefined();
});

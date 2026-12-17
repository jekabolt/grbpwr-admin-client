import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  basisChange,
  clothFormAnswerProblem,
  fitBasisMark,
  readGarmentFitBasis,
  sheetWithoutSha256,
  type BasisFetch,
  type BasisFile,
  type ClothFormAnswer,
} from './basis';
import { goldenShirt, manualClock, movePoint, stubTransport } from './garment-edit.test-fixture';
import { createGarmentEditLink } from './link';
import type { GarmentPartMap } from './part-map';
import { garmentKey, isFullResend, type GarmentEdit } from './protocol';
import realMap from './shirt-golden.map.json';

/*
 * A made-up `GetTechCard` answer until the storage chat's commit lands: the real golden part map,
 * an invented mannequin and invented file contents. Hashes come from node:crypto, not from the
 * code under test.
 */

const MAP = realMap as unknown as GarmentPartMap;
const GARMENT = garmentKey(MAP.garment, MAP.size);
const encode = (value: string) => new TextEncoder().encode(value);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const FILES: Record<string, Uint8Array> = {
  'https://files.test/pose-3.json': encode('{"schema":"mannequin-pose/2","joints":[]}'),
  'https://files.test/front.dxf': encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\nfront'),
  'https://files.test/back.dxf': encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\nback'),
  'https://files.test/old-sleeve.dxf': encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\nsleeve'),
};
const hashOf = (url: string) => sha256(FILES[url]);

function answer(patch: Partial<ClothFormAnswer> = {}): ClothFormAnswer {
  return {
    saveToken: 'cf2.41.3.3.aaaa.bbbb.cccc.dddd.eeee.ffff',
    stateId: 'cf1.0123456789abcdef0123456789abcdef',
    model: 3,
    map: MAP,
    mannequin: {
      model: 3,
      sex: 'GENDER_ENUM_MALE',
      measurementsMm: { chest: 980, waist: 840, height: 1820 },
      poseSchema: 2,
      poseUrl: 'https://files.test/pose-3.json',
      poseSha256: hashOf('https://files.test/pose-3.json'),
    },
    sheets: [
      {
        line: 'shirt-front',
        url: 'https://files.test/front.dxf',
        sha256: hashOf('https://files.test/front.dxf'),
      },
      {
        line: 'shirt-back',
        url: 'https://files.test/back.dxf',
        sha256: hashOf('https://files.test/back.dxf'),
      },
    ],
    ...patch,
  };
}

/** The old sleeve sheet: written before sheets had a sha256. */
const OLD_SHEET = { line: 'shirt-sleeve', url: 'https://files.test/old-sleeve.dxf', sha256: '' };

function files(overrides: Record<string, Uint8Array> = {}) {
  const asked: BasisFile[] = [];
  const fetchFile = vi.fn<BasisFetch>(async (file) => {
    asked.push(file);
    const bytes = overrides[file.url] ?? FILES[file.url];
    if (!bytes) throw new Error(`404 ${file.url}`);
    return bytes;
  });
  return { fetchFile, asked };
}

function tampered(url: string): Record<string, Uint8Array> {
  const bytes = FILES[url].slice();
  bytes[bytes.length - 1] ^= 1;
  return { [url]: bytes };
}

describe('the basis of a fit comes from one answer', () => {
  it('takes the map, mannequin, pose and sheets of one answer and only its files', async () => {
    const { fetchFile, asked } = files();
    const result = await readGarmentFitBasis(answer(), fetchFile);
    if (!result.ok) throw new Error(result.problem);
    const { basis } = result;
    expect(basis.answer.saveToken).toBe(answer().saveToken);
    expect(basis.answer.map).toBe(MAP);
    expect(basis.pose).toEqual(FILES['https://files.test/pose-3.json']);
    expect([...basis.sheets.keys()]).toEqual(['shirt-front', 'shirt-back']);
    expect(basis.sheets.get('shirt-back')).toEqual(FILES['https://files.test/back.dxf']);
    expect(basis.unverifiedSheets).toEqual([]);
    expect(fitBasisMark(basis)).toBe('verified');
    // Nothing is read but the files the answer names: no model or pose call of its own.
    expect(asked.map((file) => file.url).sort()).toEqual([
      'https://files.test/back.dxf',
      'https://files.test/front.dxf',
      'https://files.test/pose-3.json',
    ]);
    expect(asked.find((file) => file.kind === 'pose')?.sha256).toBe(answer().mannequin?.poseSha256);
  });

  it('keeps its own copy of the bytes', async () => {
    const shared = FILES['https://files.test/front.dxf'].slice();
    const { fetchFile } = files({ 'https://files.test/front.dxf': shared });
    const result = await readGarmentFitBasis(answer(), fetchFile);
    if (!result.ok) throw new Error(result.problem);
    shared[0] ^= 1;
    expect(result.basis.sheets.get('shirt-front')).toEqual(FILES['https://files.test/front.dxf']);
  });

  it('refuses a pose file that does not match its sha256', async () => {
    const { fetchFile } = files(tampered('https://files.test/pose-3.json'));
    const result = await readGarmentFitBasis(answer(), fetchFile);
    expect(result).toMatchObject({
      ok: false,
      problem: 'the pose file does not match its sha256',
      file: { kind: 'pose' },
    });
  });

  it('refuses a sheet that does not match its sha256', async () => {
    const { fetchFile } = files(tampered('https://files.test/back.dxf'));
    const result = await readGarmentFitBasis(answer(), fetchFile);
    expect(result).toMatchObject({
      ok: false,
      problem: 'sheet shirt-back does not match its sha256',
      file: { kind: 'sheet', line: 'shirt-back' },
    });
  });

  it('takes a sheet without a sha256 and marks it unverified', async () => {
    expect(sheetWithoutSha256()).toBe('mark-unverified');
    const { fetchFile } = files();
    const result = await readGarmentFitBasis(
      answer({ sheets: [...answer().sheets, OLD_SHEET] }),
      fetchFile,
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.basis.unverifiedSheets).toEqual(['shirt-sleeve']);
    expect(fitBasisMark(result.basis)).toBe('unverified');
    expect(result.basis.sheets.get('shirt-sleeve')).toEqual(
      FILES['https://files.test/old-sleeve.dxf'],
    );
  });

  it('the default mannequin is the client constant: no mannequin field, no pose file', async () => {
    const { fetchFile, asked } = files();
    const result = await readGarmentFitBasis(answer({ model: 0, mannequin: null }), fetchFile);
    if (!result.ok) throw new Error(result.problem);
    expect(result.basis.pose).toBeNull();
    expect(asked.some((file) => file.kind === 'pose')).toBe(false);
  });

  it('a fit model with no pose: measurements only, no pose file', async () => {
    const { fetchFile, asked } = files();
    const mannequin = answer().mannequin;
    if (!mannequin) throw new Error('no mannequin');
    const noPose = { ...mannequin, poseSchema: 0, poseUrl: '', poseSha256: '' };
    const result = await readGarmentFitBasis(answer({ mannequin: noPose }), fetchFile);
    if (!result.ok) throw new Error(result.problem);
    expect(result.basis.pose).toBeNull();
    expect(asked.some((file) => file.kind === 'pose')).toBe(false);
  });

  it('a fit model with no sex is unspecified: it reads, and setting it later is a rebuild', async () => {
    const { fetchFile } = files();
    const mannequin = answer().mannequin;
    if (!mannequin) throw new Error('no mannequin');
    const unspecified = { ...mannequin, sex: '' };
    const result = await readGarmentFitBasis(answer({ mannequin: unspecified }), fetchFile);
    if (!result.ok) throw new Error(result.problem);
    expect(result.basis.answer.mannequin?.sex).toBe('');
    expect(basisChange(answer({ mannequin: unspecified }), answer())).toBe('rebuild');
  });

  it('refuses a state id in place of the save token before reading any file', async () => {
    const { fetchFile } = files();
    const stateId = answer().stateId ?? '';
    const result = await readGarmentFitBasis(answer({ saveToken: stateId }), fetchFile);
    expect(result).toEqual({ ok: false, problem: 'the save token must start with cf2.' });
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('refuses when sha256 cannot be computed, and an empty file', async () => {
    const noDigest = await readGarmentFitBasis(answer(), files().fetchFile, {
      digest: async () => '',
    });
    expect(noDigest).toMatchObject({ ok: false, problem: 'sha256 cannot be computed here' });
    const empty = await readGarmentFitBasis(
      answer(),
      files({ 'https://files.test/front.dxf': new Uint8Array() }).fetchFile,
    );
    expect(empty).toMatchObject({ ok: false, problem: 'sheet shirt-front is empty' });
  });

  it('a failed read names the file; an abort rejects', async () => {
    const missing = await readGarmentFitBasis(
      answer({ sheets: [{ ...answer().sheets[0], url: 'https://files.test/gone.dxf' }] }),
      files().fetchFile,
    );
    expect(missing).toMatchObject({
      ok: false,
      problem: 'sheet shirt-front could not be read: 404 https://files.test/gone.dxf',
    });
    const controller = new AbortController();
    const aborting: BasisFetch = async () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    };
    await expect(
      readGarmentFitBasis(answer(), aborting, { signal: controller.signal }),
    ).rejects.toThrow();
  });

  it('checks the answer', () => {
    const mannequin = answer().mannequin;
    if (!mannequin) throw new Error('no mannequin');
    const sheet = answer().sheets[0];
    const cases: [Partial<ClothFormAnswer>, RegExp][] = [
      [{ saveToken: 'cf2.' }, /save token/],
      [{ stateId: 'cf2.abc' }, /state id/],
      [{ model: -1 }, /model/],
      [{ map: { ...MAP, size: '' } }, /part map: size/],
      [{ model: 0 }, /default mannequin/],
      [{ mannequin: null }, /no mannequin for model 3/],
      [{ mannequin: { ...mannequin, model: 4 } }, /model 4/],
      [{ mannequin: { ...mannequin, measurementsMm: {} } }, /no measurements/],
      [{ mannequin: { ...mannequin, measurementsMm: { chest: 0 } } }, /chest/],
      [{ mannequin: { ...mannequin, poseSha256: '' } }, /pose sha256/],
      [{ mannequin: { ...mannequin, poseSha256: 'A'.repeat(64) } }, /pose sha256/],
      [{ mannequin: { ...mannequin, poseSchema: 1.5 } }, /pose schema/],
      [{ mannequin: { ...mannequin, poseSchema: 0 } }, /no pose file or sha256/],
      [{ mannequin: { ...mannequin, poseUrl: '' } }, /no pose file/],
      [{ sheets: [] }, /no pattern sheets/],
      [{ sheets: [sheet, sheet] }, /appears twice/],
      [{ sheets: [{ ...sheet, url: '' }] }, /no file/],
      [{ sheets: [{ ...sheet, sha256: 'abc' }] }, /sha256 must be empty/],
    ];
    for (const [patch, problem] of cases)
      expect(clothFormAnswerProblem(answer(patch))).toMatch(problem);
    expect(clothFormAnswerProblem(answer())).toBeNull();
    expect(clothFormAnswerProblem(answer({ stateId: undefined }))).toBeNull();
  });
});

describe('a fresh answer: same, resend or rebuild', () => {
  const resigned = (value: ClothFormAnswer): ClothFormAnswer => ({
    ...value,
    mannequin: value.mannequin && { ...value.mannequin, poseUrl: 'https://files.test/pose-3b' },
    sheets: value.sheets.map((sheet) => ({ ...sheet, url: `${sheet.url}?sig=2` })),
  });

  it('same token, map and mannequin is the same basis, even with new signed links', () => {
    expect(basisChange(answer(), structuredClone(answer()))).toBe('same');
    expect(basisChange(answer(), resigned(answer()))).toBe('same');
  });

  it('another token with the same map and mannequin is a full resend', () => {
    expect(basisChange(answer(), answer({ saveToken: 'cf2.41.3.3.new' }))).toBe('resend');
  });

  it('another map or mannequin is a rebuild', () => {
    const seams = MAP.seams.map((seam, i) => (i === 0 ? { ...seam, stitch: 'other' } : seam));
    const mannequin = answer().mannequin;
    if (!mannequin) throw new Error('no mannequin');
    const taller = { ...mannequin, measurementsMm: { ...mannequin.measurementsMm, height: 1830 } };
    const repose = { ...mannequin, poseSha256: 'f'.repeat(64) };
    expect(basisChange(answer(), answer({ map: { ...MAP, seams } }))).toBe('rebuild');
    expect(basisChange(answer(), answer({ mannequin: taller }))).toBe('rebuild');
    expect(basisChange(answer(), answer({ mannequin: repose }))).toBe('rebuild');
    expect(basisChange(answer(), answer({ map: { ...MAP, seams }, saveToken: 'cf2.x' }))).toBe(
      'rebuild',
    );
  });

  it('another garment, size or model is another fit', () => {
    expect(() => basisChange(answer(), answer({ map: { ...MAP, size: 'L' } }))).toThrow(TypeError);
    expect(() => basisChange(answer(), answer({ map: { ...MAP, garment: 'x' } }))).toThrow(
      TypeError,
    );
    expect(() => basisChange(answer(), answer({ model: 0, mannequin: null }))).toThrow(TypeError);
  });
});

describe('a stale save: recompute on the fresh answer', () => {
  function fit() {
    const transport = stubTransport(GARMENT);
    const shirt = goldenShirt();
    const editor = createGarmentEditLink({
      garment: GARMENT,
      transport,
      initial: shirt,
      clock: manualClock(),
    });
    const summary = (edit: GarmentEdit) => `${edit.phase} r${edit.revision} b${edit.base}`;
    return { transport, shirt, editor, summary };
  }

  it('same map: the whole garment goes again on the new basis', () => {
    const { transport, shirt, editor, summary } = fit();
    editor.commit(movePoint(shirt, 'FP_R', 5, 0.01, 0));
    // The save came back stale: the content on the server moved; read the card again.
    const change = basisChange(answer(), answer({ saveToken: 'cf2.41.3.3.moved' }));
    expect(change).toBe('resend');
    editor.resend();
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2']);
    expect(isFullResend(transport.sent[1])).toBe(true);
  });

  it('another map: a new link, and the old one sends nothing more', () => {
    const { transport, shirt, editor } = fit();
    editor.commit(movePoint(shirt, 'FP_R', 5, 0.01, 0));
    const seams = MAP.seams.slice(1);
    expect(basisChange(answer(), answer({ map: { ...MAP, seams } }))).toBe('rebuild');
    editor.dispose();
    editor.commit(movePoint(shirt, 'FP_R', 6, 0.01, 0));
    editor.resend();
    expect(transport.sent).toHaveLength(1);
  });
});

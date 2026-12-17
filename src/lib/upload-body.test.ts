import { describe, expect, it } from 'vitest';
import { inMemoryBlob } from './upload-body';

describe('inMemoryBlob', () => {
  it('keeps every byte and the type', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 37, 80, 68, 70]);
    const file = new File([bytes], 'sole.pdf', { type: 'application/pdf' });
    const copy = await inMemoryBlob(file);
    expect(copy).not.toBe(file);
    expect(copy.size).toBe(file.size);
    expect(copy.type).toBe('application/pdf');
    expect(new Uint8Array(await copy.arrayBuffer())).toEqual(bytes);
  });

  it('falls back to octet-stream when the type is unknown', async () => {
    const copy = await inMemoryBlob(new File(['x'], 'scan.stl'));
    expect(copy.type).toBe('application/octet-stream');
  });

  it('survives an empty file', async () => {
    const copy = await inMemoryBlob(new File([], 'empty.bin', { type: 'text/plain' }));
    expect(copy.size).toBe(0);
  });

  it('goes into FormData under the original name', async () => {
    const file = new File(['abc'], 'heel-counter.dxf', { type: 'image/vnd.dxf' });
    const form = new FormData();
    form.append('file', await inMemoryBlob(file), file.name);
    const part = form.get('file') as File;
    expect(part.name).toBe('heel-counter.dxf');
    expect(await part.text()).toBe('abc');
  });
});

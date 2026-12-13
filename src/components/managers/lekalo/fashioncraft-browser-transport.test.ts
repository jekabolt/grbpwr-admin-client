import { describe, expect, it } from 'vitest';

import {
  fashionCraftBrowserMetrics,
  sendFashionCraftBrowserCommands,
  setFashionCraftBrowserPaused,
  startFashionCraftBrowserFit,
} from './fashioncraft-browser-transport';

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  sent: unknown[] = [];
  terminated = false;

  postMessage(message: unknown) {
    this.sent.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe('FashionCraft browser transport', () => {
  it('streams records, buffers pause, and forwards interactive commands', async () => {
    const worker = new FakeWorker();
    const abort = new AbortController();
    const fit = startFashionCraftBrowserFit(
      { version: 1 },
      abort.signal,
      () => worker,
      'https://admin.example/lekalo/fashioncraft/lekalo-fashioncraft.wasm',
    );
    const reader = fit.body.getReader();

    expect(worker.sent[0]).toMatchObject({
      type: 'fit',
      request: '{"version":1}',
    });
    worker.emit({
      type: 'ready',
      wasmBytes: 123,
      fetchMs: 4,
      compileMs: 5,
      instantiateMs: 6,
      missingImports: [],
    });
    worker.emit({ type: 'record', text: '{"type":"start"}' });
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('{"type":"start"}\n');

    await setFashionCraftBrowserPaused(fit.sessionId, true, abort.signal);
    worker.emit({ type: 'record', text: '{"type":"frame","step":1}' });
    await setFashionCraftBrowserPaused(fit.sessionId, false, abort.signal);
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      '{"type":"frame","step":1}\n',
    );

    await sendFashionCraftBrowserCommands(
      fit.sessionId,
      [{ type: 'settle', requestId: 7 }],
      abort.signal,
    );
    expect(worker.sent[1]).toEqual({
      type: 'commands',
      commands: '{"type":"settle","requestId":7}\n',
    });
    expect(fashionCraftBrowserMetrics(fit.sessionId)).toMatchObject({
      wasmBytes: 123,
      compileMs: 5,
    });

    abort.abort();
    expect((await reader.read()).done).toBe(true);
    expect(worker.terminated).toBe(true);
  });
});

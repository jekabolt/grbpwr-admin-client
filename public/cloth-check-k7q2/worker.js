// Запуск солвера рубашки (Rust → WebAssembly, цель wasm32-wasip1) во вкладке браузера.
// Минимальная системная прослойка WASI preview1: сцена приходит как stdin, кадры уходят в stdout.
// Файлов, сети и потоков у модуля нет.
const ENOSYS = 52, EBADF = 8, ESPIPE = 70;

self.onmessage = async (event) => {
  const { wasmUrl, sceneUrl, every } = event.data;
  var started = performance.now();
  try {
    const t0 = performance.now();
    const headers = {};
    const grab = (name) => (r) => { headers[name] = { status: r.status, ...Object.fromEntries(r.headers.entries()) }; return r.arrayBuffer(); };
    const [wasmBytes, sceneBytes] = await Promise.all([
      fetch(wasmUrl).then(grab('solver.wasm')),
      fetch(sceneUrl).then(grab('scene.json')).then((b) => new Uint8Array(b)),
    ]);
    const t1 = performance.now();
    const module = await WebAssembly.compile(wasmBytes);
    const t2 = performance.now();

    let memory;
    const view = () => new DataView(memory.buffer);
    const bytes = () => new Uint8Array(memory.buffer);
    let stdinAt = 0;
    let line = [];
    let lineBytes = 0;
    let lines = 0;
    let outBytes = 0;
    let stderr = '';
    const decoder = new TextDecoder();

    const flushLine = () => {
      lines += 1;
      // каждый N-й кадр и все короткие записи (start, done) отдаём странице
      if (lineBytes < 4096 || lines % every === 0) {
        const joined = new Uint8Array(lineBytes);
        let at = 0;
        for (const part of line) { joined.set(part, at); at += part.length; }
        self.postMessage({ type: 'line', lines, text: decoder.decode(joined), ms: performance.now() - started });
      }
      line = [];
      lineBytes = 0;
    };

    const wasi = {
      args_sizes_get: (countPtr, sizePtr) => { view().setUint32(countPtr, 0, true); view().setUint32(sizePtr, 0, true); return 0; },
      args_get: () => 0,
      environ_sizes_get: (countPtr, sizePtr) => { view().setUint32(countPtr, 0, true); view().setUint32(sizePtr, 0, true); return 0; },
      environ_get: () => 0,
      clock_time_get: (id, _precision, timePtr) => {
        const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6));
        view().setBigUint64(timePtr, ns, true);
        return 0;
      },
      fd_read: (fd, iovsPtr, iovsLen, nreadPtr) => {
        if (fd !== 0) return EBADF;
        let read = 0;
        for (let i = 0; i < iovsLen; i += 1) {
          const ptr = view().getUint32(iovsPtr + i * 8, true);
          const len = view().getUint32(iovsPtr + i * 8 + 4, true);
          const take = Math.min(len, sceneBytes.length - stdinAt);
          bytes().set(sceneBytes.subarray(stdinAt, stdinAt + take), ptr);
          stdinAt += take;
          read += take;
          if (take < len) break;
        }
        view().setUint32(nreadPtr, read, true);
        return 0;
      },
      fd_write: (fd, iovsPtr, iovsLen, nwrittenPtr) => {
        let written = 0;
        for (let i = 0; i < iovsLen; i += 1) {
          const ptr = view().getUint32(iovsPtr + i * 8, true);
          const len = view().getUint32(iovsPtr + i * 8 + 4, true);
          const chunk = bytes().slice(ptr, ptr + len);
          written += len;
          if (fd === 1) {
            outBytes += len;
            let from = 0;
            for (let k = 0; k < chunk.length; k += 1) {
              if (chunk[k] === 10) {
                line.push(chunk.subarray(from, k));
                lineBytes += k - from;
                flushLine();
                from = k + 1;
              }
            }
            if (from < chunk.length) { line.push(chunk.subarray(from)); lineBytes += chunk.length - from; }
          } else if (fd === 2) {
            stderr += decoder.decode(chunk);
          } else {
            return EBADF;
          }
        }
        view().setUint32(nwrittenPtr, written, true);
        return 0;
      },
      fd_close: () => 0,
      fd_seek: () => ESPIPE,
      fd_fdstat_get: (fd, statPtr) => {
        if (fd > 2) return EBADF;
        const v = view();
        v.setUint8(statPtr, 2); // символьное устройство
        v.setUint16(statPtr + 2, 0, true);
        v.setBigUint64(statPtr + 8, 0xffffffffffffffffn, true);
        v.setBigUint64(statPtr + 16, 0xffffffffffffffffn, true);
        return 0;
      },
      fd_prestat_get: () => EBADF,
      fd_prestat_dir_name: () => EBADF,
      random_get: (ptr, len) => {
        for (let at = 0; at < len; at += 65536) {
          const part = new Uint8Array(Math.min(65536, len - at));
          crypto.getRandomValues(part);
          bytes().set(part, ptr + at);
        }
        return 0;
      },
      sched_yield: () => 0,
      proc_exit: (code) => { throw { exit: code }; },
    };

    const missing = [];
    const imports = { wasi_snapshot_preview1: {} };
    for (const item of WebAssembly.Module.imports(module)) {
      if (item.module !== 'wasi_snapshot_preview1') throw new Error(`Неожиданный импорт ${item.module}.${item.name}`);
      if (!wasi[item.name]) missing.push(item.name);
      imports.wasi_snapshot_preview1[item.name] = wasi[item.name] ?? (() => ENOSYS);
    }

    const instance = await WebAssembly.instantiate(module, imports);
    const t3 = performance.now();
    memory = instance.exports.memory;
    self.postMessage({ type: 'ready', headers, fetchMs: t1 - t0, compileMs: t2 - t1, instantiateMs: t3 - t2, wasmBytes: wasmBytes.byteLength, sceneBytes: sceneBytes.length, missing });

    started = performance.now();
    let exitCode = 0;
    try {
      instance.exports._start();
    } catch (error) {
      if (error && typeof error.exit === 'number') exitCode = error.exit;
      else throw error;
    }
    self.postMessage({
      type: 'finished', exitCode, runMs: performance.now() - started, lines, outBytes,
      memoryMb: memory.buffer.byteLength / 1048576, stderr: stderr.slice(-2000),
    });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error && error.stack ? error.stack : error) });
  }
};

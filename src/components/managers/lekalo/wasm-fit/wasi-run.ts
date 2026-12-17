// Runs the cloth solver module (Rust → wasm32-wasip1) with a minimal WASI preview1 layer:
// the scene arrives as stdin, NDJSON records leave on stdout. The only file system is one folder
// `/work` held in memory (for `pack <scene> <folder>`); no network or threads are exposed, so the
// module can only compute from what it is given.

const ENOSYS = 52;
const EBADF = 8;
const ESPIPE = 70;
const ENOENT = 44;
const ENOTDIR = 54;
const EEXIST = 20;
const WORK = '/work';
const WORK_FD = 3;
const FILETYPE_DIRECTORY = 3;
const FILETYPE_REGULAR = 4;

export interface WasiRunOptions {
  /** argv after the program name, e.g. `['pack', '/work/scene.json', '/work/out']`. */
  readonly args?: readonly string[];
  /** Files of `/work`, by path inside it (`scene.json`); written files land here too. */
  readonly files?: Map<string, Uint8Array>;
  /**
   * More stdin once the given bytes are used up: may block (a worker waiting on a shared buffer)
   * and returns an empty array at end of input. Without it stdin ends with the given bytes.
   */
  readonly readStdin?: (maxBytes: number) => Uint8Array;
  /** Called before every stdout write; may block, which is how a run is paused. */
  readonly beforeStdout?: () => void;
}

type OpenFile = { path: string; at: number; directory: boolean };

export interface WasiRunResult {
  readonly exitCode: number;
  readonly lines: number;
  readonly stderr: string;
  readonly memoryBytes: number;
  /** WASI calls the module imports that this layer answers with ENOSYS. */
  readonly unsupported: readonly string[];
}

class WasiExit {
  readonly code: number;
  constructor(code: number) {
    this.code = code;
  }
}

/** Runs `_start` synchronously; `onLine` receives every stdout line without its newline. */
export function runWasiSolver(
  module: WebAssembly.Module,
  stdin: Uint8Array,
  onLine: (line: Uint8Array) => void,
  options: WasiRunOptions = {},
): WasiRunResult {
  const files = options.files ?? new Map<string, Uint8Array>();
  const directories = new Set<string>(['']);
  const open = new Map<number, OpenFile>();
  let nextFd = WORK_FD + 1;
  const encoder = new TextEncoder();
  const argv = ['lekalo-fashioncraft', ...(options.args ?? [])].map((a) =>
    encoder.encode(`${a}\0`),
  );
  let memory: WebAssembly.Memory | undefined;
  const view = () => new DataView(memory!.buffer);
  const bytes = () => new Uint8Array(memory!.buffer);
  let stdinAt = 0;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let lines = 0;
  let stderr = '';
  const decoder = new TextDecoder();

  const flush = () => {
    const joined = new Uint8Array(pendingBytes);
    let at = 0;
    for (const part of pending) {
      joined.set(part, at);
      at += part.length;
    }
    pending = [];
    pendingBytes = 0;
    lines += 1;
    onLine(joined);
  };

  const iovecs = (iovsPtr: number, iovsLen: number) =>
    Array.from({ length: iovsLen }, (_, i) => ({
      ptr: view().getUint32(iovsPtr + i * 8, true),
      len: view().getUint32(iovsPtr + i * 8 + 4, true),
    }));

  // Written files grow by doubling; `sizes` keeps their true length.
  const sizes = new Map<string, number>();
  const sizeOf = (path: string) => sizes.get(path) ?? files.get(path)?.length ?? 0;

  /** A path inside `/work`, without leading or trailing slashes; null for an unknown base. */
  const resolve = (fd: number, pathPtr: number, pathLen: number): string | null => {
    const base = fd === WORK_FD ? '' : open.get(fd)?.directory ? open.get(fd)!.path : null;
    if (base === null) return null;
    const relative = decoder.decode(bytes().subarray(pathPtr, pathPtr + pathLen));
    const parts: string[] = base ? base.split('/') : [];
    for (const part of relative.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return parts.join('/');
  };

  const writeStat = (ptr: number, filetype: number, size: number) => {
    const v = view();
    for (let k = 0; k < 64; k += 8) v.setBigUint64(ptr + k, 0n, true);
    v.setUint8(ptr + 16, filetype);
    v.setBigUint64(ptr + 24, 1n, true);
    v.setBigUint64(ptr + 32, BigInt(size), true);
  };

  const wasi: Record<string, (...args: never[]) => number> = {
    args_sizes_get: (countPtr: number, sizePtr: number) => {
      view().setUint32(countPtr, argv.length, true);
      view().setUint32(
        sizePtr,
        argv.reduce((sum, a) => sum + a.length, 0),
        true,
      );
      return 0;
    },
    args_get: (argvPtr: number, bufPtr: number) => {
      let at = bufPtr;
      argv.forEach((a, i) => {
        view().setUint32(argvPtr + i * 4, at, true);
        bytes().set(a, at);
        at += a.length;
      });
      return 0;
    },
    environ_sizes_get: (countPtr: number, sizePtr: number) => {
      view().setUint32(countPtr, 0, true);
      view().setUint32(sizePtr, 0, true);
      return 0;
    },
    environ_get: () => 0,
    clock_time_get: (id: number, _precision: bigint, timePtr: number) => {
      const ns =
        id === 0 ? BigInt(Date.now()) * 1_000_000n : BigInt(Math.round(performance.now() * 1e6));
      view().setBigUint64(timePtr, ns, true);
      return 0;
    },
    fd_read: (fd: number, iovsPtr: number, iovsLen: number, nreadPtr: number) => {
      const file = open.get(fd);
      if (file && !file.directory) {
        const data = files.get(file.path) ?? new Uint8Array(0);
        let got = 0;
        for (const { ptr, len } of iovecs(iovsPtr, iovsLen)) {
          const take = Math.max(0, Math.min(len, sizeOf(file.path) - file.at));
          bytes().set(data.subarray(file.at, file.at + take), ptr);
          file.at += take;
          got += take;
          if (take < len) break;
        }
        view().setUint32(nreadPtr, got, true);
        return 0;
      }
      if (fd !== 0) return EBADF;
      let read = 0;
      const vectors = iovecs(iovsPtr, iovsLen);
      if (stdinAt >= stdin.length && options.readStdin) {
        const first = vectors.find(({ len }) => len > 0);
        if (first) {
          const more = options.readStdin(first.len);
          bytes().set(more, first.ptr);
          read = more.length;
        }
        view().setUint32(nreadPtr, read, true);
        return 0;
      }
      for (const { ptr, len } of vectors) {
        const take = Math.min(len, stdin.length - stdinAt);
        bytes().set(stdin.subarray(stdinAt, stdinAt + take), ptr);
        stdinAt += take;
        read += take;
        if (take < len) break;
      }
      view().setUint32(nreadPtr, read, true);
      return 0;
    },
    fd_write: (fd: number, iovsPtr: number, iovsLen: number, nwrittenPtr: number) => {
      if (fd === 1) options.beforeStdout?.();
      let written = 0;
      for (const { ptr, len } of iovecs(iovsPtr, iovsLen)) {
        const chunk = bytes().slice(ptr, ptr + len);
        written += len;
        if (fd === 1) {
          let from = 0;
          for (let k = 0; k < chunk.length; k += 1) {
            if (chunk[k] !== 10) continue;
            pending.push(chunk.subarray(from, k));
            pendingBytes += k - from;
            flush();
            from = k + 1;
          }
          if (from < chunk.length) {
            pending.push(chunk.subarray(from));
            pendingBytes += chunk.length - from;
          }
        } else if (fd === 2) {
          stderr += decoder.decode(chunk);
        } else {
          const file = open.get(fd);
          if (!file || file.directory) return EBADF;
          const old = files.get(file.path) ?? new Uint8Array(0);
          const end = file.at + chunk.length;
          const data = end > old.length ? new Uint8Array(Math.max(end, old.length * 2)) : old;
          if (data !== old) data.set(old);
          data.set(chunk, file.at);
          file.at = end;
          files.set(file.path, data);
          sizes.set(file.path, Math.max(sizes.get(file.path) ?? old.length, end));
        }
      }
      view().setUint32(nwrittenPtr, written, true);
      return 0;
    },
    fd_close: (fd: number) => {
      open.delete(fd);
      return 0;
    },
    fd_seek: (fd: number, offset: bigint, whence: number, newOffsetPtr: number) => {
      const file = open.get(fd);
      if (!file || file.directory) return ESPIPE;
      const base = whence === 0 ? 0 : whence === 1 ? file.at : sizeOf(file.path);
      file.at = Math.max(0, base + Number(offset));
      view().setBigUint64(newOffsetPtr, BigInt(file.at), true);
      return 0;
    },
    fd_filestat_get: (fd: number, statPtr: number) => {
      const file = open.get(fd) ?? (fd === WORK_FD ? { path: '', at: 0, directory: true } : null);
      if (!file) return EBADF;
      writeStat(statPtr, file.directory ? FILETYPE_DIRECTORY : FILETYPE_REGULAR, sizeOf(file.path));
      return 0;
    },
    path_filestat_get: (
      fd: number,
      _flags: number,
      pathPtr: number,
      pathLen: number,
      statPtr: number,
    ) => {
      const path = resolve(fd, pathPtr, pathLen);
      if (path === null) return EBADF;
      if (directories.has(path)) writeStat(statPtr, FILETYPE_DIRECTORY, 0);
      else if (files.has(path)) writeStat(statPtr, FILETYPE_REGULAR, sizeOf(path));
      else return ENOENT;
      return 0;
    },
    path_create_directory: (fd: number, pathPtr: number, pathLen: number) => {
      const path = resolve(fd, pathPtr, pathLen);
      if (path === null) return EBADF;
      if (directories.has(path) || files.has(path)) return EEXIST;
      directories.add(path);
      return 0;
    },
    path_open: (
      fd: number,
      _dirflags: number,
      pathPtr: number,
      pathLen: number,
      oflags: number,
      _rightsBase: bigint,
      _rightsInheriting: bigint,
      _fdflags: number,
      fdPtr: number,
    ) => {
      const path = resolve(fd, pathPtr, pathLen);
      if (path === null) return EBADF;
      const create = (oflags & 1) !== 0;
      const wantsDirectory = (oflags & 2) !== 0;
      const exclusive = (oflags & 4) !== 0;
      const truncate = (oflags & 8) !== 0;
      let directory = directories.has(path);
      if (directory) {
        if (exclusive) return EEXIST;
      } else if (files.has(path)) {
        if (wantsDirectory) return ENOTDIR;
        if (exclusive) return EEXIST;
        if (truncate) {
          files.set(path, new Uint8Array(0));
          sizes.set(path, 0);
        }
      } else if (create && !wantsDirectory) {
        files.set(path, new Uint8Array(0));
        sizes.set(path, 0);
      } else {
        return ENOENT;
      }
      directory = directories.has(path);
      const id = nextFd++;
      open.set(id, { path, at: 0, directory });
      view().setUint32(fdPtr, id, true);
      return 0;
    },
    fd_fdstat_get: (fd: number, statPtr: number) => {
      const file = open.get(fd);
      if (fd > 2 && fd !== WORK_FD && !file) return EBADF;
      const v = view();
      v.setUint8(
        statPtr,
        fd <= 2 ? 2 : fd === WORK_FD || file?.directory ? FILETYPE_DIRECTORY : FILETYPE_REGULAR,
      ); // 2: character device
      v.setUint16(statPtr + 2, 0, true);
      v.setBigUint64(statPtr + 8, 0xffffffffffffffffn, true);
      v.setBigUint64(statPtr + 16, 0xffffffffffffffffn, true);
      return 0;
    },
    fd_prestat_get: (fd: number, ptr: number) => {
      if (fd !== WORK_FD) return EBADF;
      view().setUint8(ptr, 0); // directory
      view().setUint32(ptr + 4, WORK.length, true);
      return 0;
    },
    fd_prestat_dir_name: (fd: number, ptr: number, len: number) => {
      if (fd !== WORK_FD) return EBADF;
      bytes().set(encoder.encode(WORK).subarray(0, len), ptr);
      return 0;
    },
    random_get: (ptr: number, len: number) => {
      for (let at = 0; at < len; at += 65536) {
        const part = new Uint8Array(Math.min(65536, len - at));
        crypto.getRandomValues(part);
        bytes().set(part, ptr + at);
      }
      return 0;
    },
    sched_yield: () => 0,
    proc_exit: (code: number) => {
      throw new WasiExit(code);
    },
  };

  const unsupported: string[] = [];
  const preview1: Record<string, (...args: never[]) => number> = {};
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module !== 'wasi_snapshot_preview1')
      throw new Error(`cloth solver module: unexpected import ${item.module}.${item.name}`);
    const fn = wasi[item.name];
    if (!fn) unsupported.push(item.name);
    preview1[item.name] = fn ?? (() => ENOSYS);
  }

  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: preview1 });
  memory = instance.exports.memory as WebAssembly.Memory;
  let exitCode = 0;
  try {
    (instance.exports._start as () => void)();
  } catch (error) {
    if (error instanceof WasiExit) exitCode = error.code;
    else throw error;
  }
  if (pendingBytes > 0) flush();
  for (const [path, size] of sizes) files.set(path, files.get(path)!.subarray(0, size));
  return { exitCode, lines, stderr, memoryBytes: memory.buffer.byteLength, unsupported };
}

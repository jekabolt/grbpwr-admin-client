import wasmUrl from '../vendor/lib/cloth/pkg/cloth_solver.wasm?url';

/** The cloth solver module, compiled once per page and handed to every Play's preparation. */
let solverModule: Promise<WebAssembly.Module> | undefined;
export function solverModuleOf() {
  if (!solverModule) {
    const startedAt = performance.now();
    solverModule = fetch(wasmUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`cloth solver module: HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((bytes) => WebAssembly.compile(bytes))
      .then((module) => {
        console.info(
          `[gpufit] solver module compiled in ${(performance.now() - startedAt).toFixed(0)} ms`,
        );
        return module;
      });
    solverModule.catch(() => (solverModule = undefined));
  }
  return solverModule;
}

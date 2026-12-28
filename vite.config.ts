import { localTeamOrigin } from './scripts/dev-team-origin';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { execSync } from 'child_process';
import path from 'path';
import { defineConfig, loadEnv, type PluginOption } from 'vite';
// @ts-ignore - plain JS helper shared with the Vercel serverless function (api/media-proxy.js)
import { proxyMedia } from './api/media-proxy.js';
// @ts-ignore - plain JS helper shared with the Vercel serverless function (api/translate.js)
import { translateFields } from './api/_openrouter.js';

const PRODUCTION_BACKEND_HOSTS = new Set(['api.lekalo.studio', 'backend.grbpwr.com']);

function isProductionBackend(value?: string) {
  if (!value) return false;

  try {
    return PRODUCTION_BACKEND_HOSTS.has(new URL(value).hostname.replace(/\.$/, ''));
  } catch {
    return false;
  }
}

/**
 * Dev-only: serves POST /api/translate locally (production uses the Vercel
 * function at api/translate.js). Registered as a pre-middleware so it runs
 * before the `/api` dev proxy below would forward the request to the backend.
 */
function translateApiPlugin(apiKey?: string, model?: string) {
  return {
    name: 'translate-api',
    apply: 'serve' as const,
    configureServer(server: {
      middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void };
    }) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method === 'POST' && req.url?.startsWith('/api/translate')) {
          const sendJson = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const translations = await translateFields({
              source: body.source,
              targets: body.targets,
              constraints: body.constraints,
              context: body.context,
              apiKey,
              model,
            });
            sendJson(200, { translations });
          } catch (e: any) {
            sendJson(502, { error: e?.message || 'Translation failed' });
          }
          return;
        }
        next();
      });
    },
  };
}

/** Dev-only: uses the production proxy implementation so its security and byte semantics match. */
function mediaProxyPlugin(allowedHosts?: string) {
  return {
    name: 'media-proxy',
    apply: 'serve' as const,
    configureServer(server: {
      middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void };
    }) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.startsWith('/media-proxy?')) {
          try {
            const url = new URL(req.url!, `http://${req.headers.host}`);
            const targetUrl = url.searchParams.get('url');
            await proxyMedia(targetUrl, res, allowedHosts);
          } catch (e) {
            res.statusCode = 502;
            res.end('Proxy fetch failed');
          }
          return;
        }
        next();
      });
    },
  };
}

// Tab title and link-preview text are build-time values: the legacy admin keeps today's wording, a
// lekalo build sets VITE_APP_TITLE / VITE_APP_DESCRIPTION to its own neutral text.
const DEFAULT_APP_TITLE = 'GRBPWR';
const DEFAULT_APP_DESCRIPTION = 'grbpwr admin panel';

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function appMetaPlugin(title?: string, description?: string): PluginOption {
  const t = escapeHtml(title?.trim() || DEFAULT_APP_TITLE);
  const d = escapeHtml(description?.trim() || DEFAULT_APP_DESCRIPTION);
  return {
    name: 'app-meta',
    transformIndexHtml: {
      order: 'pre',
      handler: (html: string) =>
        html.replaceAll('%APP_TITLE%', t).replaceAll('%APP_DESCRIPTION%', d),
    },
  };
}

/** Release = git sha. Vercel exposes it as VERCEL_GIT_COMMIT_SHA; a local build asks git. */
function gitRelease(env: Record<string, string>) {
  const fromEnv = (env.SENTRY_RELEASE || env.VERCEL_GIT_COMMIT_SHA || '').trim();
  if (fromEnv) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

/**
 * Source maps go to Sentry only from a build that has SENTRY_AUTH_TOKEN (plus SENTRY_ORG and
 * SENTRY_PROJECT). Without it the plugin is not added: nothing is uploaded and no map is emitted.
 * With it the maps are 'hidden' (no sourceMappingURL in the bundle) and deleted after upload.
 */
function sentrySourceMaps(env: Record<string, string>, release: string): PluginOption[] {
  const { SENTRY_AUTH_TOKEN: authToken, SENTRY_ORG: org, SENTRY_PROJECT: project } = env;
  if (!authToken) return [];
  if (!org || !project) {
    console.warn('[sentry] SENTRY_AUTH_TOKEN is set without SENTRY_ORG/SENTRY_PROJECT: no upload');
    return [];
  }
  // The plugin's own return type is a structural stub, not vite's Plugin.
  return sentryVitePlugin({
    org,
    project,
    authToken,
    telemetry: false,
    release: { name: release || undefined, inject: false },
    sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
  }) as unknown as PluginOption[];
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const sentryOn = Boolean(env.VITE_SENTRY_DSN?.trim());
  // The release also versions persistent parser data; it must exist even when Sentry is disabled.
  // Vercel supplies the commit SHA, while local/other builds read HEAD.
  const release = gitRelease(env);
  const sentryPlugins = sentryOn && command === 'build' ? sentrySourceMaps(env, release) : [];
  const apiProxyTarget = env.VITE_API_BASE_URL || 'http://localhost:3999';

  if (
    command === 'serve' &&
    env.ALLOW_PROD_BACKEND !== '1' &&
    [env.VITE_SERVER_URL, apiProxyTarget].some(isProductionBackend)
  ) {
    throw new Error(
      'Local dev refused: production backend detected; set ALLOW_PROD_BACKEND=1 to override.',
    );
  }

  return {
    plugins: [
      {
        name: 'deployed-revision',
        apply: 'build',
        generateBundle() {
          // A branch tip or PR preview is not evidence that a specific build is live.
          // Emit only the public Git hash. Never publish arbitrary release strings.
          const commit = /^[0-9a-f]{40}$/.test(release) ? release : null;
          this.emitFile({
            type: 'asset',
            fileName: 'build-revision.json',
            source: JSON.stringify({ commit }),
          });
        },
      },
      appMetaPlugin(env.VITE_APP_TITLE, env.VITE_APP_DESCRIPTION),
      mediaProxyPlugin(env.MEDIA_PROXY_ALLOWED_HOSTS),
      translateApiPlugin(env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL),
      react({
        // Only treat .tsx/.jsx as component modules so constants and utils don't trigger Fast Refresh warnings
        include: /\.(tsx|jsx)$/,
      }),
      ...sentryPlugins,
    ],
    define: {
      __APP_RELEASE__: JSON.stringify(release),
    },
    resolve: {
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      alias: {
        '@': path.resolve(__dirname, './src'),
        components: path.resolve(__dirname, './src/components'),
        constants: path.resolve(__dirname, './src/constants'),
        context: path.resolve(__dirname, './src/context'),
        hooks: path.resolve(__dirname, './src/hooks'),
        lib: path.resolve(__dirname, './src/lib'),
        types: path.resolve(__dirname, './src/types'),
        ui: path.resolve(__dirname, './src/ui'),
        utils: path.resolve(__dirname, './src/utils'),
        styles: path.resolve(__dirname, './src/styles'),
        api: path.resolve(__dirname, './src/api'),
        // dxf-viewer does `import opentype from "opentype.js"`, but opentype's ESM build
        // (dist/opentype.mjs, the `module` entry rollup picks) exports only named symbols —
        // the production build fails with "default is not exported". Point rollup at the CJS
        // build instead; the commonjs interop then synthesises the default export. Dev
        // (esbuild) interops either way.
        'opentype.js': path.resolve(__dirname, 'node_modules/opentype.js/dist/opentype.js'),
      },
    },
    server: {
      port: 4040,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
          secure: apiProxyTarget.startsWith('https://'),
          configure(proxy) {
            if (command !== 'serve' || env.VITE_SERVER_URL) return;
            proxy.on('proxyReq', (outgoing, request) => {
              const origin = localTeamOrigin(
                apiProxyTarget,
                env.VITE_DEV_HOST,
                env.VITE_DEFAULT_TEAM,
                request,
              );
              if (origin) outgoing.setHeader('Origin', origin);
            });
          },
        },
      },
    },
    worker: {
      // Vite's default worker format is iife, which breaks the moment a worker chunk
      // contains a dynamic import (the nesting worker's dependency graph does).
      format: 'es' as const,
    },
    optimizeDeps: {
      // Three's WebGPU capability module uses top-level await. The cloth runtime is lazy and only
      // runs in current WebGPU-capable browsers, but Vite still discovers that dependency during
      // the initial dev scan. Its legacy default esbuild target otherwise crashes the whole card
      // before auth or the lazy Phase-E door can render.
      esbuildOptions: { target: 'esnext' },
    },
    build: {
      outDir: 'dist',
      sourcemap: sentryPlugins.length > 0 ? ('hidden' as const) : false,
      minify: 'esbuild',
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
  };
});

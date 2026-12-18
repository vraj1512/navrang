// Vite config for the Navrang ERP frontend (replaces craco.config.js).
//
// Compatibility goals (so nothing changes for staff, nginx, the service worker
// or the Docker build):
//   - build output keeps the CRA layout: build/index.html, build/static/{js,css,media}
//   - asset file names keep the CRA shape <name>.<8 hex>.<ext>, because
//     nginx.conf and public/service-worker.js only treat hex-hashed
//     /static/... paths as immutable
//   - source code keeps using process.env.REACT_APP_* ; the same values are
//     inlined at build time here, so no app code had to be rewritten
//   - dev server stays on port 3000 and honours DISABLE_HOT_RELOAD=true
//   - vitest runs the existing jest-style tests (globals + jsdom)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REACT_APP_PREFIX = 'REACT_APP_';

// Collect every REACT_APP_* value the CRA build would have exposed, from
// .env files and from the real process environment (Docker build args / CI).
function collectReactAppEnv(mode) {
  const fromFiles = loadEnv(mode, __dirname, REACT_APP_PREFIX);
  const collected = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(REACT_APP_PREFIX)) collected[key] = value;
  }
  for (const [key, value] of Object.entries(fromFiles)) {
    collected[key] = value;
  }
  return collected;
}

export default defineConfig(({ mode }) => {
  const nodeEnv = mode === 'production' ? 'production' : mode === 'test' ? 'test' : 'development';
  const definedProcessEnv = { NODE_ENV: nodeEnv, ...collectReactAppEnv(mode) };

  return {
    plugins: [react()],
    // CRA allowed JSX inside plain .js files; Vite/esbuild needs to be told.
    esbuild: {
      loader: 'jsx',
      include: /src\/.*\.[jt]sx?$/,
      exclude: [],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    // The dev-server dependency scanner runs its own esbuild pass, which does
    // not inherit the `esbuild` block above; without this it cannot parse JSX
    // inside .js files and skips pre-bundling entirely.
    optimizeDeps: {
      entries: ['index.html'],
      esbuildOptions: {
        loader: { '.js': 'jsx' },
      },
    },
    // Replaces webpack's DefinePlugin for process.env.* lookups in app code.
    define: {
      'process.env': JSON.stringify(definedProcessEnv),
    },
    server: {
      port: 3000,
      host: true,
      strictPort: false,
      hmr: process.env.DISABLE_HOT_RELOAD === 'true' ? false : undefined,
      watch:
        process.env.DISABLE_HOT_RELOAD === 'true'
          ? { ignored: ['**/*'] }
          : { ignored: ['**/node_modules/**', '**/.git/**', '**/build/**', '**/dist/**'] },
    },
    preview: {
      port: 4173,
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      target: ['chrome87', 'firefox78', 'safari14', 'edge88'],
      sourcemap: false,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          // Hex hashes keep the existing nginx.conf / service-worker.js
          // immutable regex (^/static/(js|css|media)/...<8+ hex>...) matching.
          hashCharacters: 'hex',
          entryFileNames: 'static/js/[name].[hash:8].js',
          chunkFileNames: 'static/js/[name].[hash:8].chunk.js',
          assetFileNames: (assetInfo) => {
            const original = assetInfo.names?.[0] ?? assetInfo.name ?? '';
            if (/\.css$/i.test(original)) {
              return 'static/css/[name].[hash:8][extname]';
            }
            return 'static/media/[name].[hash:8][extname]';
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      environmentOptions: {
        jsdom: {
          url: 'http://localhost',
        },
      },
      css: false,
      include: ['src/**/*.{test,spec}.{js,jsx,ts,tsx}'],
      exclude: ['node_modules', 'build'],
    },
  };
});

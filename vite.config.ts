import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function collectBuildIndexMeta(rootDir: string) {
  let packageVersion = '0.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string') packageVersion = pkg.version;
  } catch {
    // ignore
  }

  const migrations: Array<{ id: string; filename: string; description: string }> = [];
  try {
    const migrationsDir = path.resolve(rootDir, 'migrations');
    if (fs.existsSync(migrationsDir)) {
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => /^\d+_.*\.sql$/i.test(f))
        .sort();
      for (const filename of files) {
        const id = filename.split('_')[0] || filename;
        let description = filename.replace(/^\d+_/, '').replace(/\.sql$/i, '').replace(/_/g, ' ');
        try {
          const firstLine = fs
            .readFileSync(path.resolve(migrationsDir, filename), 'utf8')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .find((line) => line.startsWith('--'));
          if (firstLine) {
            const cleaned = firstLine.replace(/^--+\s*/, '').trim();
            if (cleaned.length > 0) description = cleaned;
          }
        } catch {
          // keep filename fallback
        }
        migrations.push({ id, filename, description });
      }
    }
  } catch {
    // ignore
  }

  let gitSha: string | null = null;
  const recentCommits: Array<{ sha: string; date: string; subject: string }> = [];
  try {
    const raw = execFileSync(
      'git',
      ['log', '-n', '15', '--date=short', '--pretty=format:%h\t%ad\t%s'],
      { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2500 },
    ).trim();
    if (raw) {
      for (const line of raw.split(/\r?\n/)) {
        const [sha, date, ...subjectParts] = line.split('\t');
        const subject = subjectParts.join('\t').trim();
        if (sha && subject) {
          recentCommits.push({ sha: sha.trim(), date: (date || '').trim(), subject });
        }
      }
      if (recentCommits.length > 0) {
        gitSha = recentCommits[0].sha;
      }
    }
  } catch {
    // Git metadata is optional outside git checkouts
  }

  return {
    builtAt: new Date().toISOString().slice(0, 10),
    packageVersion,
    latestMigration: migrations.length > 0 ? migrations[migrations.length - 1].id : null,
    migrations,
    gitSha,
    recentCommits,
  };
}

export default defineConfig(() => {
  const buildIndexMeta = collectBuildIndexMeta(import.meta.dirname);
  return {
    define: {
      __RIGSTATS_BUILD_META__: JSON.stringify(buildIndexMeta),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: null,
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          id: '/',
          name: 'RigStats — Vehicle Operating Cost Tracker',
          short_name: 'RigStats',
          description:
            'Offline-first multi-vehicle fuel economy, maintenance, insurance, and operating cost tracker with real-time household sync.',
          theme_color: '#181A18',
          background_color: '#EBE7DF',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/assets/aistudio/**'],
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      // Guard vite-plugin-pwa's dev virtual module against Vite 8's HMR transport throwing
      // `Cannot read properties of undefined (reading 'send')` before/without an active WebSocket.
      {
        name: 'guard-pwa-dev-hmr-send',
        apply: 'serve',
        enforce: 'post',
        transform(code: string, id: string) {
          if (!id.includes('pwa-entry-point-loaded')) return null;
          return code.replace(
            /import\.meta\.hot\.send\(\s*['"]vite-pwa-plugin:dev-ready['"]\s*\);?/,
            "if (import.meta.hot) { import.meta.hot.on('vite:ws:connect', () => { import.meta.hot?.send('vite-pwa-plugin:dev-ready'); }); }"
          );
        },
      },
      // Copies src/assets into dist/ so root-relative URLs still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|react-is|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-recharts',
                test: /node_modules[\\/](recharts|victory-vendor|react-redux|@reduxjs|immer|reselect)[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-d3',
                test: /node_modules[\\/]d3-/,
                priority: 24,
              },
              {
                name: 'vendor-maps',
                test: /node_modules[\\/](leaflet|react-leaflet|@react-leaflet)[\\/]/,
                priority: 23,
              },
              {
                name: 'vendor-virtual',
                test: /node_modules[\\/]@tanstack[\\/]/,
                priority: 21,
              },
              {
                name: 'vendor-motion',
                test: /node_modules[\\/](motion|framer-motion)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-papaparse',
                test: /node_modules[\\/]papaparse[\\/]/,
                priority: 18,
              },
              {
                name: 'vendor-icons',
                test: /node_modules[\\/]lucide-react[\\/]/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

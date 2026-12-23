/// <reference types="vitest" />
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { headersFor, redirectFor } from './scripts/site-rules.ts'
import type { VercelConfig } from './scripts/site-rules.ts'
import { buildCommit } from './scripts/build-info.ts'
import { parseChangelog } from './scripts/changelog.ts'

// The response headers and redirects from vercel.json, and 404.html with status 404 for an unknown
// address, in `npm run preview` too, so a local preview answers and blocks as the deployed site
// does. scripts/check-headers.mjs checks the built site with them.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as VercelConfig

function vercelRules(): Plugin {
  return {
    name: 'vercel-rules',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '/').split('?')[0]
        for (const [key, value] of headersFor(vercel, path)) res.setHeader(key, value)
        const redirect = redirectFor(vercel, path)
        if (!redirect) return next()
        res.writeHead(redirect.status, { Location: redirect.location }).end()
      })
      // Runs after Vite has looked for the file, with the address of the page it found.
      return () => {
        server.middlewares.use((req, res, next) => {
          const path = (req.url ?? '/').split('?')[0]
          if (['/index.html', '/embed.html'].includes(path)) return next()
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
          res.end(readFileSync(resolve(import.meta.dirname, 'dist/404.html')))
        })
      }
    },
  }
}

const commit = buildCommit(import.meta.dirname, process.env)
// What the page shows as new: the newest few entries of the changelog.
const news = parseChangelog(readFileSync(new URL('./CHANGELOG.md', import.meta.url), 'utf8')).entries.slice(0, 6)

// version.json names the deployed commit, so an open page can notice a newer version. Without Git
// information there is no such file, and the page does not ask for it.
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      if (commit) this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ commit })}\n` })
    },
  }
}

// Writes how much code each package adds to the build, for .github/scripts/bundle-size.mjs.
function bundleParts(): Plugin {
  return {
    name: 'bundle-parts',
    apply: 'build',
    generateBundle(_options, bundle) {
      const sizes = new Map<string, number>()
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue
        for (const [id, module] of Object.entries(file.modules)) {
          const name = /.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)?.[1].replace('\\', '/') ?? 'this repository'
          sizes.set(name, (sizes.get(name) ?? 0) + module.renderedLength)
        }
      }
      mkdirSync('node_modules/.tmp', { recursive: true })
      writeFileSync('node_modules/.tmp/bundle-parts.json', JSON.stringify([...sizes].sort((a, b) => b[1] - a[1])))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Several pages and no fallback: an unknown address is not the dashboard.
  appType: 'mpa',
  plugins: [react(), tailwindcss(), bundleParts(), versionFile(), vercelRules()],
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit),
    __NEWS__: JSON.stringify(news),
  },
  build: {
    rollupOptions: {
      // The dashboard, and the read-only chart page that may be framed (#196).
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        embed: resolve(import.meta.dirname, 'embed.html'),
        notFound: resolve(import.meta.dirname, '404.html'),
      },
      output: {
        manualChunks(id) {
          if (/[\\/]node_modules[\\/]recharts[\\/]/.test(id)) {
            return 'recharts'
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // `npm run test:coverage` (CI) prints a summary for the app code; the tests are not counted.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/main.tsx'],
      reporter: ['text-summary', 'text'],
      // Floor measured on 2026-12-21 (Node 24, vitest 5.0.5, v8). Raise deliberately.
      // MetricChart.tsx is chart-body-heavy in jsdom; global floor leaves room while
      // still catching broad regressions. Per-file floors protect the data/logic core.
      thresholds: {
        statements: 90,
        branches: 85,
        functions: 90,
        lines: 91,
        'src/metrics.ts': { statements: 97, branches: 93, functions: 100, lines: 99 },
        'src/api.ts': { statements: 93, branches: 88, functions: 96, lines: 94 },
        'src/useHistory.ts': { statements: 95, branches: 84, functions: 90, lines: 96 },
        'src/trends.ts': { statements: 99, branches: 94, functions: 100, lines: 100 },
        'src/time.ts': { statements: 96, branches: 92, functions: 100, lines: 97 },
      },
    },
  },
})

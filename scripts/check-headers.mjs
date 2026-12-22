// Checks the built site against the response headers in vercel.json, as a browser would:
// serves dist/ with `vite preview` (which sends the headers from vercel.json, see vite.config.ts),
// then checks that every response carries those headers and that every script, style, image and
// font the page asks for is allowed by the Content Security Policy. A script from another host,
// an inline script or a resource outside the policy fails the check.
//
// Usage: npm run build && npm run test:headers  (or node scripts/check-headers.mjs)
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = resolve(root, 'dist');
const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
// As on Vercel, a path gets the headers of every rule whose source matches it (a later rule
// replaces an earlier header with the same name).
const rules = vercel.headers.map(rule => ({ pattern: new RegExp(`^${rule.source}$`), headers: rule.headers }));
const allKeys = [...new Set(vercel.headers.flatMap(rule => rule.headers.map(header => header.key)))];
function headersFor(path) {
  const headers = new Map();
  for (const rule of rules) {
    if (!rule.pattern.test(path)) continue;
    for (const { key, value } of rule.headers) headers.set(key, value);
  }
  return headers;
}
const csp = headersFor('/').get('Content-Security-Policy') ?? '';
const PORT = 4180;
const base = `http://localhost:${PORT}/`;
const failures = [];
const checked = [];

if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('dist/index.html is missing. Run `npm run build` first.');
  process.exit(1);
}

function fail(message) {
  failures.push(message);
}

function parseCsp(value) {
  const directives = new Map();
  for (const part of value.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) directives.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return directives;
}

const policy = parseCsp(csp);

function allowedBy(directive, rawUrl) {
  const tokens = policy.get(directive) ?? policy.get('default-src') ?? [];
  let url;
  try {
    url = new URL(rawUrl, base);
  } catch {
    return false;
  }
  for (const token of tokens) {
    if (token === "'self'" && url.origin === new URL(base).origin) return true;
    if (token === "'none'") continue;
    if (token === '*') return true;
    if (token.startsWith("'")) continue;
    if (/^[a-z][a-z0-9+.-]*:$/i.test(token)) {
      if (url.protocol === token.toLowerCase()) return true;
    } else if (token.includes('://')) {
      try {
        if (url.origin === new URL(token).origin) return true;
      } catch {
        // not a valid source expression
      }
    }
  }
  return false;
}

function checkAllowed(kind, directive, rawUrl) {
  if (!allowedBy(directive, rawUrl)) {
    fail(`${kind} ${rawUrl} is blocked by ${directive}: ${csp}`);
  }
}

async function checkResponse(path, { type, contains, status = 200 } = {}) {
  const response = await fetch(new URL(path, base), { redirect: 'manual' });
  const body = await response.text();
  if (response.status !== status) fail(`${path}: HTTP ${response.status}, expected ${status}`);
  if (type && !type.test(response.headers.get('content-type') ?? '')) {
    fail(`${path}: content-type ${response.headers.get('content-type')}, expected ${type}`);
  }
  if (contains && !body.includes(contains)) fail(`${path}: body does not contain ${JSON.stringify(contains)}`);
  const want = headersFor(new URL(path, base).pathname);
  for (const key of allKeys) {
    const value = want.get(key) ?? null;
    if (response.headers.get(key) !== value) {
      fail(`${path}: ${key} is ${JSON.stringify(response.headers.get(key))}, expected ${JSON.stringify(value)}`);
    }
  }
  checked.push(path);
  return body;
}

function attributes(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) attrs[match[1].toLowerCase()] = match[2];
  return attrs;
}

function checkHtml(html) {
  const inlineAllowed = (policy.get('script-src') ?? []).includes("'unsafe-inline'");
  let entryScript = null;
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = attributes(match[1]);
    if (attrs.src) {
      checkAllowed('script', 'script-src', attrs.src);
      if (entryScript === null && attrs.src.startsWith('/')) entryScript = attrs.src;
    } else if (!inlineAllowed && match[2].trim() !== '') {
      fail(`inline script is blocked by script-src: ${csp}`);
    }
  }
  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = attributes(match[1]);
    if (!attrs.href) continue;
    const rel = (attrs.rel ?? '').toLowerCase();
    // An address for search engines; the browser does not load it.
    if (rel === 'canonical') continue;
    const directive = rel === 'stylesheet' ? 'style-src'
      : rel === 'modulepreload' ? 'script-src'
      : rel === 'preload' && attrs.as === 'font' ? 'font-src'
      : rel === 'icon' || rel === 'apple-touch-icon' ? 'img-src'
      : 'default-src';
    checkAllowed(`link[rel=${rel || 'none'}]`, directive, attrs.href);
  }
  for (const match of html.matchAll(/<img\b([^>]*)>/gi)) {
    const attrs = attributes(match[1]);
    if (attrs.src) checkAllowed('image', 'img-src', attrs.src);
  }
  if (!inlineAllowed && /\sstyle="/i.test(html)) {
    fail(`inline style attribute is blocked by style-src: ${csp}`);
  }
  return entryScript;
}

function checkCss(css, path) {
  const imports = new Set();
  for (const match of css.matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/gi)) {
    imports.add(match[1].trim());
    checkAllowed(`${path} @import`, 'style-src', match[1]);
  }
  for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/gi)) {
    const url = match[1].trim();
    if (url.startsWith('data:') || url.startsWith('#') || imports.has(url)) continue;
    const isFont = /\.(woff2?|ttf|otf|eot)([?#]|$)/i.test(url);
    checkAllowed(`${path} url()`, isFont ? 'font-src' : 'img-src', url);
  }
}

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 200));
  }
  throw new Error(`vite preview did not start on ${base}`);
}

let stopping = false;
server.on('exit', code => {
  if (!stopping) failures.push(`vite preview exited with ${code}; is port ${PORT} in use?`);
});

try {
  await waitForServer();

  const html = await checkResponse('/', { type: /^text\/html/ });
  const script = checkHtml(html);
  if (!script) fail('/: no script tag');
  else await checkResponse(script, { type: /^(text|application)\/javascript/ });

  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = attributes(match[1]);
    if (!attrs.href?.startsWith('/')) continue;
    const rel = (attrs.rel ?? '').toLowerCase();
    if (rel === 'stylesheet') {
      const css = await checkResponse(attrs.href, { type: /^text\/css/ });
      checkCss(css, attrs.href);
    } else {
      await checkResponse(attrs.href);
    }
  }

  // The read-only chart page may be framed, and nothing else may (#196).
  const embedHtml = await checkResponse('/embed.html', { type: /^text\/html/ });
  const embedScript = checkHtml(embedHtml);
  if (!embedScript) fail('/embed.html: no script tag');
  else await checkResponse(embedScript, { type: /^(text|application)\/javascript/ });
  for (const path of ['/', '/embed', '/embedded']) {
    if (!/frame-ancestors 'none'/.test(headersFor(path).get('Content-Security-Policy') ?? '')) fail(`${path} may be framed`);
  }

  // An unknown address gets the site's own page, still with status 404 (#200).
  let notFoundHtml = '';
  for (const path of ['/no-such-page', '/owner/repo', '/assets/no-such-file.js']) {
    notFoundHtml = await checkResponse(path, { type: /^text\/html/, contains: '<h1', status: 404 });
    if (!notFoundHtml.includes('Page not found')) fail(`${path}: not the page for wrong addresses`);
  }
  checkHtml(notFoundHtml);
  for (const path of ['/docs', '/docs/', '/docs/core/usage']) {
    const response = await fetch(new URL(path, base), { redirect: 'manual' });
    if (response.status !== 307 || response.headers.get('location') !== 'https://budgetgate.github.io/docs/dashboard/') {
      fail(`${path}: HTTP ${response.status} to ${response.headers.get('location')}, expected a redirect to the documentation`);
    }
    checked.push(path);
  }

  // None of the site's own links may lead to that page. tests/browser/run.mjs checks the links the
  // app draws.
  for (const [page, body] of [['/', html], ['/embed.html', embedHtml], ['/404.html', notFoundHtml]]) {
    for (const match of body.matchAll(/<(?:a|link)\b[^>]*?\shref="(\/[^"]*)"/g)) {
      const { status } = await fetch(new URL(match[1], base));
      if (status !== 200) fail(`${page} links to ${match[1]}: HTTP ${status}`);
    }
  }

  const schemaBody = await checkResponse('/history.schema.json', { type: /^application\/json/ });
  try {
    JSON.parse(schemaBody);
  } catch {
    fail('/history.schema.json: not JSON');
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  stopping = true;
  server.kill();
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}
console.log(`Checked ${checked.join(', ')} with the headers from vercel.json.`);
console.log('Every resource the page loads is allowed by the Content Security Policy.');

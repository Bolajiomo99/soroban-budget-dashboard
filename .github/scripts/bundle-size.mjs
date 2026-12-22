// Reports the compressed size of every file the build produces, with the change from the base
// branch, and fails when a kind of file is over its limit in .github/bundle-budget.json.
//
//   node .github/scripts/bundle-size.mjs [dist] [base dist]
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [dist = 'dist', baseDist] = process.argv.slice(2);
const budget = JSON.parse(readFileSync(new URL('../bundle-budget.json', import.meta.url), 'utf8'));
const PARTS_FILE = 'node_modules/.tmp/bundle-parts.json';

function kindOf(file) {
  const ext = extname(file);
  if (ext === '.js') return 'scripts';
  if (ext === '.css') return 'styles';
  if (ext === '.woff2') return 'fonts';
  // Loaded by chats and home screens, not by a visit to the page.
  if (/^(link-preview|icon-\d+|apple-touch-icon)\.png$/.test(file)) return 'previews';
  return 'other';
}

// Compressed bytes per file. Vite's content hash is left out of the name, so that a file can be
// matched with its older version. Pictures and fonts are often compressed already, so the smaller
// of the two sizes counts.
function measure(dir) {
  const sizes = new Map();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = path.slice(join(dir, '/').length).replaceAll('\\', '/').replace(/^(assets\/.+)-[\w-]{8}(\.\w+)$/, '$1$2');
    const content = readFileSync(path);
    sizes.set(name, (sizes.get(name) ?? 0) + Math.min(content.length, gzipSync(content, { level: 9 }).length));
  }
  return sizes;
}

const kB = bytes => `${(bytes / 1000).toFixed(1)} kB`;
function change(now, before) {
  const diff = now - before;
  return diff === 0 ? '0' : `${diff > 0 ? '+' : '−'}${kB(Math.abs(diff))}`;
}

const sizes = measure(dist);
const base = baseDist && existsSync(baseDist) ? measure(baseDist) : null;
const lines = ['## Download size', '', '| File (gzip) | Size | Change from base |', '|---|--:|--:|'];
for (const name of [...new Set([...sizes.keys(), ...(base?.keys() ?? [])])].sort()) {
  const now = sizes.get(name) ?? 0;
  lines.push(`| ${name}${sizes.has(name) ? '' : ' (removed)'} | ${kB(now)} | ${base ? change(now, base.get(name) ?? 0) : 'no base build'} |`);
}

lines.push('', '| Kind | Size | Limit | |', '|---|--:|--:|---|');
const over = [];
for (const [kind, limit] of Object.entries(budget)) {
  let total = 0;
  for (const [name, size] of sizes) if (kindOf(name) === kind) total += size;
  if (total > limit) over.push(`${kind}: ${kB(total)} is over the limit of ${kB(limit)}`);
  lines.push(`| ${kind} | ${kB(total)} | ${kB(limit)} | ${total > limit ? 'over the limit' : 'ok'} |`);
}

if (existsSync(PARTS_FILE)) {
  const parts = JSON.parse(readFileSync(PARTS_FILE, 'utf8'));
  lines.push('', '| Largest parts (before minifying and compressing) | Size |', '|---|--:|');
  for (const [name, size] of parts.slice(0, 10)) lines.push(`| ${name} | ${kB(size)} |`);
}

const report = lines.join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
if (over.length > 0) {
  console.error(`\n${over.join('\n')}\nSee "Download size" in CONTRIBUTING.md.`);
  process.exitCode = 1;
}

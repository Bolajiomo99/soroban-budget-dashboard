// Reads the built page and fails when something a shared link, a home screen or a search engine
// needs is missing: a tag, or a picture that a tag or the manifest names (#166).
//
// Usage: npm run build && npm run test:page
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_URL = 'https://budgetgate-dashboard.vercel.app/';
// Small enough for a chat to load at once; the services allow several megabytes.
const MAX_PREVIEW_BYTES = 150_000;

// The content of a file of the built site, or null when it is not there.
export type ReadFile = (path: string) => Buffer | null;

function tags(html: string, name: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(tag =>
    Object.fromEntries([...tag[1].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1].toLowerCase(), m[2]])));
}

function pngSize(content: Buffer): string | null {
  if (content.subarray(1, 4).toString('latin1') !== 'PNG') return null;
  return `${content.readUInt32BE(16)}x${content.readUInt32BE(20)}`;
}

export function checkPage(html: string, read: ReadFile): string[] {
  const problems: string[] = [];
  const metas = tags(html, 'meta');
  const links = tags(html, 'link');
  const meta = (key: string) => metas.find(m => m.name === key || m.property === key)?.content ?? '';
  const link = (rel: string) => links.find(l => l.rel === rel)?.href ?? '';
  const picture = (what: string, path: string, size: string) => {
    const content = read(path);
    if (!content) problems.push(`${what}: ${path} does not exist`);
    else if (pngSize(content) !== size) problems.push(`${what}: ${path} is ${pngSize(content) ?? 'not a PNG'}, expected ${size}`);
    return content;
  };

  if (!/<html[^>]*\slang="en"/i.test(html)) problems.push('html has no lang="en"');
  if (!/<title>[^<]+<\/title>/i.test(html)) problems.push('title is missing');
  for (const key of [
    'description', 'theme-color', 'og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image',
    'og:image:type', 'og:image:width', 'og:image:height', 'og:image:alt', 'og:locale', 'twitter:card',
  ]) {
    if (!meta(key)) problems.push(`meta ${key} is missing`);
  }
  // The same statement as in the README.
  for (const key of ['description', 'og:description']) {
    if (!/early-stage and not audited/i.test(meta(key))) problems.push(`meta ${key} does not say that the project is early-stage and not audited`);
  }
  if (!/sample data/i.test(meta('og:image:alt'))) problems.push('meta og:image:alt does not say that the picture shows sample data');
  if (link('canonical') !== SITE_URL) problems.push(`canonical address is not ${SITE_URL}`);
  if (meta('og:url') !== SITE_URL) problems.push(`og:url is not ${SITE_URL}`);

  const image = meta('og:image');
  if (image && !image.startsWith(SITE_URL)) problems.push(`og:image is not a full address on ${SITE_URL}`);
  else if (image) {
    const content = picture('og:image', image.slice(SITE_URL.length), `${meta('og:image:width')}x${meta('og:image:height')}`);
    if (content && content.length > MAX_PREVIEW_BYTES) problems.push(`og:image is ${content.length} bytes, more than ${MAX_PREVIEW_BYTES}`);
  }

  if (!link('apple-touch-icon')) problems.push('apple-touch-icon is missing');
  else picture('apple-touch-icon', link('apple-touch-icon').slice(1), '180x180');

  const manifestFile = link('manifest') ? read(link('manifest').slice(1)) : null;
  if (!manifestFile) problems.push('manifest is missing');
  else {
    const manifest = JSON.parse(manifestFile.toString()) as Record<string, unknown> & { icons?: { src: string; sizes: string; purpose?: string }[] };
    for (const key of ['name', 'short_name', 'start_url', 'display', 'background_color', 'theme_color']) {
      if (!manifest[key]) problems.push(`manifest ${key} is missing`);
    }
    const icons = manifest.icons ?? [];
    for (const icon of icons) picture('manifest icon', icon.src.slice(1), icon.sizes);
    for (const size of ['192x192', '512x512']) if (!icons.some(icon => icon.sizes === size)) problems.push(`manifest has no ${size} icon`);
    if (!icons.some(icon => icon.purpose?.includes('maskable'))) problems.push('manifest has no maskable icon');
  }

  const robots = read('robots.txt')?.toString() ?? '';
  if (!/^User-agent: \*$/m.test(robots) || /^Disallow: \/\s*$/m.test(robots)) problems.push('robots.txt is missing or closes the site');
  const noscript = /<noscript>([\s\S]*?)<\/noscript>/i.exec(html)?.[1] ?? '';
  if (!/JavaScript/.test(noscript) || !/not audited/.test(noscript)) problems.push('noscript does not explain the page');
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('dist/index.html is missing. Run `npm run build` first.');
    process.exit(1);
  }
  const read: ReadFile = path => (existsSync(join(dist, path)) ? readFileSync(join(dist, path)) : null);
  const problems = checkPage(readFileSync(join(dist, 'index.html'), 'utf8'), read);
  for (const problem of problems) console.error(`FAIL ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log('The built page has its description, preview, icons, manifest, robots.txt and noscript text.');
}

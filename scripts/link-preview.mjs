// Makes the pictures for shared links and home screens again: npm run link-preview
//
//   public/link-preview.png      1200x630, shown by chats and social media (og:image in index.html)
//   public/icon-192.png, icon-512.png, apple-touch-icon.png      from public/favicon.svg
//
// The chart in the preview is the page's own, with the built-in sample data, and is marked as such.
// Needs Chromium for Playwright once: npx playwright-core install chromium
// Option: --no-build (use the dist/ that is there).
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 4181;
const file = path => readFileSync(join(root, path));
const dataUrl = (type, content) => `data:${type};base64,${content.toString('base64')}`;

if (!process.argv.includes('--no-build')) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const server = await preview({ root, logLevel: 'error', preview: { host: '127.0.0.1', port: PORT, strictPort: true } });
const browser = await chromium.launch();
const made = [];

async function picture(name, width, height, html) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const path = join(root, 'public', name);
  await page.screenshot({ path });
  await page.close();
  made.push(path);
}

try {
  // The chart as the page draws it. Flat panels: a blurred background makes the file much larger.
  const context = await browser.newContext({
    viewport: { width: 520, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce', bypassCSP: true,
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByRole('note', { name: 'Sample data' }).waitFor();
  await page.addStyleTag({ content: 'body::after { display: none !important } body, .glass-panel { background: #030303 !important; box-shadow: none !important }' });
  const chart = page.getByRole('region', { name: 'CPU instructions', exact: true }).locator('.recharts-wrapper');
  await chart.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const chartPng = await chart.screenshot({ animations: 'disabled' });
  await context.close();

  // One flat background colour instead of the gradient, which makes the files several times larger.
  const icon = dataUrl('image/svg+xml', Buffer.from(file('public/favicon.svg').toString().replace('fill="url(#bg)"', 'fill="#030303"')));
  const face = weight => `@font-face { font-family: JB; font-weight: ${weight === 'bold' ? 700 : 400}; src: url(${dataUrl('font/woff2', file(`src/assets/fonts/jetbrains-mono-${weight}.woff2`))}) }`;
  await picture('link-preview.png', 1200, 630, `<!doctype html><style>
    ${face('regular')} ${face('bold')}
    * { box-sizing: border-box; margin: 0 }
    body { background: #030303; color: #00ff9d; font-family: JB; padding: 32px 48px; height: 630px; display: flex; flex-direction: column; border: 2px solid #00ff9d }
    header { display: flex; align-items: center; gap: 24px }
    h1 { font-size: 52px } header img { width: 84px }
    .what { color: #fff; font-size: 26px; line-height: 1.3; margin-top: 14px }
    figure { margin-top: 18px; border: 1px solid #00ff9d; padding: 8px 14px; flex: 1; min-height: 0; display: flex; gap: 20px; align-items: center }
    figure img { height: 100%; max-width: 660px; object-fit: contain }
    figcaption { font-size: 22px; line-height: 1.4; color: #fff }
    figcaption b { display: inline-block; background: #ff0080; color: #000; padding: 4px 12px; margin-bottom: 14px }
    footer { margin-top: 16px; font-size: 22px }
  </style><header><img src="${icon}"><h1>Budget Gate dashboard</h1></header>
  <p class="what">See at which commit each function of your Soroban contract got more expensive.</p>
  <figure><img src="${dataUrl('image/png', chartPng)}"><figcaption><b>SAMPLE DATA</b><br>CPU instructions per commit. Not measurements of any contract.</figcaption></figure>
  <footer>Early-stage and not audited</footer>`);

  for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
    await picture(name, size, size, `<!doctype html><style>* { margin: 0 } img { display: block; width: ${size}px }</style><img src="${icon}">`);
  }
} finally {
  await browser.close();
  await new Promise(done => server.httpServer.close(done));
}

for (const path of made) console.log(`${path} (${(statSync(path).size / 1000).toFixed(1)} kB)`);

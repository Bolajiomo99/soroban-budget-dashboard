// Opens the built site (dist/) in headless Chromium and checks what a person sees: sample data,
// a loaded history, an error, choosing a function, typing quickly into the address field, the hosts
// the page contacts, deleting what is stored, the fonts and the page without JavaScript.
// Every console error or uncaught page error fails the run. On a failure the picture, the trace
// and the messages are kept in browser-test-results/.
//
//   npm run build && npm run test:browser
//
// Needs Chromium for playwright-core: npx playwright-core install chromium
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RESULTS = join(ROOT, 'browser-test-results');
const PREVIEW_PORT = 4178;

if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.error('dist/index.html is missing. Run npm run build first.');
  process.exit(1);
}

rmSync(RESULTS, { recursive: true, force: true });
mkdirSync(RESULTS, { recursive: true });

// A real history from core's testdata. No outside host is contacted.
function testSnapshot(name) {
  return JSON.parse(readFileSync(join(ROOT, 'src/testdata', name), 'utf8'));
}
const HISTORY = JSON.stringify({
  snapshots: [testSnapshot('counter_snapshot_v1.json'), testSnapshot('counter_snapshot_v2.json')],
});

// The histories are answered by the browser's request routing (see runScenario) at an https
// address on the reserved .test domain, so the page loads them under the site's real Content
// Security Policy (connect-src 'self' https:), as it would load a published history.
const historyBase = 'https://histories.test';
const HISTORY_RESPONSES = {
  '/history.json': { contentType: 'application/json', body: HISTORY },
  // A 200 answer that is not JSON shows the page's error state without a browser network error.
  '/not-json.json': { contentType: 'text/html', body: '<html>not a history</html>' },
};

const previewServer = await preview({
  root: ROOT,
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: PREVIEW_PORT, strictPort: true },
});
const base = `http://127.0.0.1:${PREVIEW_PORT}/`;

async function loadHistory(page, url) {
  await page.goto(base);
  await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
  await page.getByPlaceholder('Data source URL').fill(url);
  await page.getByRole('button', { name: 'Refresh Data', exact: true }).click();
  await page.getByRole('region', { name: 'Trend alerts', exact: true }).waitFor({ timeout: 10000 });
}

const SCENARIOS = [
  {
    name: 'sample data',
    async run(page) {
      await page.goto(base);
      const note = page.getByRole('note', { name: 'Sample data' });
      await note.waitFor({ timeout: 10000 });
      assert.match(await note.innerText(), /built-in examples/);
      await page.getByRole('region', { name: 'CPU instructions' }).waitFor({ timeout: 10000 });
      await page.locator('.recharts-wrapper').first().waitFor({ timeout: 10000 });
    },
  },
  {
    name: 'loaded history',
    async run(page) {
      await loadHistory(page, `${historyBase}/history.json`);
      assert.equal(await page.getByRole('note', { name: 'Sample data' }).count(), 0);
      const functions = page.getByRole('region', { name: 'Functions', exact: true });
      await functions.getByRole('button', { name: 'Show history of bump', exact: true }).waitFor({ timeout: 10000 });
      assert.match(await functions.innerText(), /bump/);
      assert.match(await functions.innerText(), /449K/);
      await page.locator('.recharts-wrapper').first().waitFor({ timeout: 10000 });
    },
  },
  {
    name: 'error',
    async run(page) {
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      await page.getByPlaceholder('Data source URL').fill(`${historyBase}/not-json.json`);
      await page.getByRole('button', { name: 'Refresh Data', exact: true }).click();
      await page.getByText('The data could not be loaded').waitFor({ timeout: 10000 });
      assert.match(await page.locator('body').innerText(), /The data source did not return JSON/);
    },
  },
  {
    name: 'choosing a function',
    async run(page) {
      await loadHistory(page, `${historyBase}/history.json`);
      const functions = page.getByRole('region', { name: 'Functions', exact: true });
      await functions.getByRole('button', { name: 'Show history of bump', exact: true }).click();
      const history = page.getByRole('region', { name: 'History of bump', exact: true });
      await history.waitFor({ timeout: 10000 });
      const rows = await history.getByRole('row').count();
      assert.ok(rows >= 3, `expected a header and two snapshot rows, got ${rows} rows`);
      assert.match(await history.innerText(), /bump/);
      await history.getByRole('button', { name: 'All functions', exact: true }).click();
      await functions.getByRole('button', { name: 'Show history of bump', exact: true }).waitFor({ timeout: 10000 });
    },
  },
  {
    name: 'typing quickly in the address field',
    async run(page) {
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      const input = page.getByPlaceholder('Data source URL');
      const url = 'https://raw.githubusercontent.com/BudgetGate/budgetgate-action-test/budgetgate-history/history.json';
      await input.click();
      await input.pressSequentially(url, { delay: 0 });
      assert.equal(await input.inputValue(), url);
      // Let React finish processing the last keystrokes; a production crash (error #185) lands here.
      await page.waitForTimeout(500);
      assert.equal(await page.getByRole('note', { name: 'Sample data' }).count(), 1);
      assert.equal(await page.getByText('Resource use').count(), 1);
    },
  },
  {
    // The privacy panel says which hosts the page contacts (src/requests.ts).
    name: 'requests',
    async run(page, { hosts }) {
      const own = new URL(base).host;
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      await page.waitForLoadState('networkidle');
      assert.deepEqual([...hosts], [own], 'a visit contacts this site only');
      await page.getByPlaceholder('Data source URL').fill(`${historyBase}/history.json`);
      await page.getByRole('button', { name: 'Refresh Data', exact: true }).click();
      await page.getByRole('region', { name: 'Trend alerts', exact: true }).waitFor({ timeout: 10000 });
      assert.deepEqual([...hosts], [own, new URL(historyBase).host], 'a source contacts its own host only');
      await page.getByPlaceholder('Data source URL').fill('owner/repo');
      await page.getByRole('button', { name: 'Refresh Data', exact: true }).click();
      await page.getByText('The data could not be loaded').waitFor({ timeout: 10000 });
      assert.deepEqual([...hosts], [own, new URL(historyBase).host, 'api.github.com'], 'a repository contacts the GitHub API only');
    },
  },
  {
    name: 'deleting what is stored',
    async run(page) {
      await loadHistory(page, `${historyBase}/history.json`);
      await page.getByRole('button', { name: 'Light', exact: false }).first().click();
      await page.goto(`${base}#privacy`);
      const panel = page.locator('#privacy');
      await panel.getByText('recent addresses', { exact: true }).waitFor({ timeout: 10000 });
      await panel.getByRole('button', { name: 'Delete everything stored' }).click();
      const result = panel.getByRole('status');
      await result.waitFor({ timeout: 10000 });
      assert.match(await result.innerText(), /recent addresses[\s\S]*colour theme/);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      assert.equal(await page.evaluate(() => window.localStorage.length), 0);
    },
  },
  {
    name: 'fonts and the style policy',
    async run(page) {
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      const result = await page.evaluate(async () => {
        await document.fonts.ready;
        const width = text => {
          const span = document.createElement('span');
          span.style.cssText = 'position: absolute; font-size: 100px; white-space: pre';
          span.textContent = text;
          document.body.append(span);
          const { width: w } = span.getBoundingClientRect();
          span.remove();
          return w / text.length;
        };
        const blocked = new Promise(done => {
          document.addEventListener('securitypolicyviolation', event => { event.stopPropagation(); done(event.violatedDirective); }, { once: true });
        });
        document.body.insertAdjacentHTML('beforeend', '<i style="color: red"></i>');
        return {
          loaded: [...document.fonts].filter(face => face.status === 'loaded' && face.family.includes('JetBrains')).map(face => face.weight),
          latin: width('transfer_from'),
          other: { cyrillic: width('перевод'), greek: width('μεταφορά') },
          blocked: await blocked,
        };
      });
      assert.ok(result.loaded.includes('700'), 'the bold file is loaded');
      assert.ok(Math.abs(result.latin - 60) < 0.5, `a function name is set in the page's font (${result.latin})`);
      // Not in the font files: the fallback is monospace too, so names stay aligned.
      for (const [script, width] of Object.entries(result.other)) assert.ok(Math.abs(width - 60) < 1.5, `${script}: ${width}`);
      // Shows that the other scenarios would notice a blocked style.
      assert.equal(result.blocked, 'style-src-attr');
    },
    expected: /Applying inline style violates/,
  },
  {
    name: 'without JavaScript',
    javaScriptEnabled: false,
    async run(page) {
      await page.goto(base);
      assert.match(await page.locator('body').innerText(), /needs JavaScript[\s\S]*not audited/);
    },
  },
];

// A page's own console error for its 404 answer, which is what these scenarios ask for.
const NOT_FOUND_MESSAGE = /status of 404/;
SCENARIOS.push(
  {
    name: 'wrong address',
    expected: NOT_FOUND_MESSAGE,
    async run(page) {
      await page.goto(base);
      const response = await page.goto(`${base}no-such-page`);
      assert.equal(response.status(), 404);
      await page.getByRole('heading', { name: 'Page not found' }).waitFor();
      assert.equal(await page.getByText('looks like the GitHub repository').isVisible(), false);
      await page.getByRole('button', { name: 'Go back' }).click();
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      assert.equal(page.url(), base);
    },
  },
  {
    name: 'wrong address without JavaScript',
    expected: NOT_FOUND_MESSAGE,
    javaScriptEnabled: false,
    async run(page) {
      const response = await page.goto(`${base}owner/repo`);
      assert.equal(response.status(), 404);
      assert.equal(await page.getByText("use your browser's Back button").isVisible(), true);
      assert.equal(await page.getByRole('button').count(), 0);
      assert.equal(await page.getByText('looks like the GitHub repository').isVisible(), false);
      await page.getByRole('link', { name: 'Go to the dashboard' }).click();
      assert.equal(page.url(), base);
    },
  },
  {
    name: 'repository address',
    expected: NOT_FOUND_MESSAGE,
    async run(page) {
      await page.goto(`${base}BudgetGate/some.repo`);
      assert.equal(await page.locator('#repository-name').innerText(), 'BudgetGate/some.repo');
      await page.route('https://api.github.com/**', route => route.fulfill({
        // GitHub's type for a file; application/json would be the listing of a folder.
        status: 200, contentType: 'application/vnd.github.v3.raw; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: HISTORY,
      }));
      await page.getByRole('link', { name: 'Open it as a data source' }).click();
      await page.getByRole('button', { name: 'Show history of bump', exact: true }).first().waitFor({ timeout: 10000 });
      assert.equal(await page.getByPlaceholder('Data source URL').inputValue(), 'BudgetGate/some.repo');
      assert.equal(await page.getByRole('note', { name: 'Sample data' }).count(), 0);
    },
  },
  {
    name: 'footer and own links',
    async run(page) {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      const footer = page.getByRole('contentinfo');
      await footer.getByRole('button', { name: 'Report a problem' }).focus();
      await page.keyboard.press('Enter');
      assert.match(await footer.innerText(), /Built-in sample data/);
      // Below the page, never over it, and no wider than the screen.
      const [content, box] = [await page.getByRole('main').boundingBox(), await footer.boundingBox()];
      assert.ok(box.y >= content.y + content.height, 'the footer covers the page');
      assert.ok(await footer.evaluate(element => element.scrollWidth <= element.clientWidth), 'the footer is too wide');
      const own = await page.locator('a[href]').evaluateAll(links => links.map(link => link.href));
      for (const href of new Set(own.filter(link => link.startsWith(base)))) {
        assert.equal((await page.request.get(href)).status(), 200, `${href} is not a page of the site`);
      }
    },
  },
  {
    name: 'newer version',
    async run(page) {
      await page.clock.install();
      await page.route('**/version.json', route => route.fulfill({ json: { commit: 'f'.repeat(40) } }));
      await page.goto(base);
      await page.getByRole('note', { name: 'Sample data' }).waitFor({ timeout: 10000 });
      assert.equal(await page.getByText('A newer version of this page').count(), 0);
      await page.clock.fastForward('16:00');
      await page.getByText('A newer version of this page').waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Load it' }).click();
      await page.getByText('A newer version of this page').waitFor({ state: 'detached', timeout: 10000 });
    },
  },
);

async function runScenario(browser, scenario) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    timezoneId: 'UTC',
    locale: 'en-US',
    reducedMotion: 'reduce',
    javaScriptEnabled: scenario.javaScriptEnabled ?? true,
  });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(`Uncaught page error: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error' && !scenario.expected?.test(message.text())) problems.push(`Console error: ${message.text()}`);
  });
  // Keep every request on this machine. Any other host gets an empty answer,
  // so the test needs no outside host and logs no network errors.
  const hosts = new Set();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    hosts.add(url.host);
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.continue();
    if (url.origin === historyBase) {
      const answer = HISTORY_RESPONSES[url.pathname];
      const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
      if (!answer) return route.fulfill({ status: 404, contentType: 'text/plain', headers, body: 'Not found' });
      return route.fulfill({ status: 200, contentType: answer.contentType, headers, body: answer.body });
    }
    return route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: '' });
  });

  const started = Date.now();
  let failure = null;
  try {
    await scenario.run(page, { base, historyBase, hosts });
    if (problems.length > 0) throw new Error(problems.join('\n'));
  } catch (error) {
    failure = error;
  }

  const slug = scenario.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  if (failure) {
    const picture = join(RESULTS, `${slug}.png`);
    try {
      await page.screenshot({ path: picture, fullPage: true });
    } catch {
      // The page may have closed; the trace and the message are still kept.
    }
    try {
      await context.tracing.stop({ path: join(RESULTS, `${slug}-trace.zip`) });
    } catch {
      // Nothing more to save.
    }
    writeFileSync(join(RESULTS, `${slug}.txt`), `${failure.stack ?? failure.message}\n\n${problems.join('\n')}\n`);
    console.error(`FAIL ${scenario.name} (${Date.now() - started} ms)\n${failure.message}`);
  } else {
    await context.tracing.stop();
    console.log(`PASS ${scenario.name} (${Date.now() - started} ms)`);
  }
  await context.close();
  return !failure;
}

let failed = 0;
const browser = await chromium.launch();
try {
  for (const scenario of SCENARIOS) {
    if (!(await runScenario(browser, scenario))) failed += 1;
  }
} finally {
  await browser.close();
  await new Promise(resolveClose => previewServer.httpServer.close(resolveClose));
}

if (failed > 0) {
  console.error(`${failed} of ${SCENARIOS.length} browser tests failed. Pictures, traces and messages are in browser-test-results/.`);
  process.exitCode = 1;
} else {
  console.log(`All ${SCENARIOS.length} browser tests passed.`);
}

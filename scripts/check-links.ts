// Checks the links in the Markdown files and the addresses in the source code.
//
//   node scripts/check-links.ts              links within the repository, anchors included; no network
//   node scripts/check-links.ts --outside    links to other sites as well (the weekly Links workflow)
//
// A broken link fails the check. An outside address that could not be judged (the server refused
// the question or was busy) is listed but does not fail it.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import * as docsLinks from '../src/docsLinks.ts';
import * as siteLinks from '../src/siteLinks.ts';
import { checkInside, isCheckable, markdownLinks, REPOSITORY_URL, sourceLinks } from './links.ts';
import type { Link } from './links.ts';

const SOURCES = /^(?:src|public|scripts|docker|tests|\.github)\/.*\.(?:tsx?|mjs|js|json|yml|css|conf|sh)$|^(?:[^/]+\.html|package\.json|vercel\.json|vite\.config\.ts|Dockerfile)$/;
const NOT_LINKS = /\.test\.tsx?$|^src\/testdata\/|package-lock\.json$|^tests\//;

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const repository = { files: new Set(files), read: (file: string) => readFileSync(file, 'utf8') };

function collect(): Link[] {
  const links: Link[] = [];
  for (const file of files) {
    if (file.endsWith('.md')) links.push(...markdownLinks(file, repository.read(file)));
    else if (SOURCES.test(file) && !NOT_LINKS.test(file)) links.push(...sourceLinks(file, repository.read(file)));
  }
  // Addresses put together in code are checked as the page uses them.
  for (const [file, module] of Object.entries({ 'src/docsLinks.ts': docsLinks, 'src/siteLinks.ts': siteLinks })) {
    for (const target of Object.values(module)) {
      if (!links.some(link => link.file === file && link.target === target)) links.push({ file, line: 1, target });
    }
  }
  return links;
}

const TIMEOUT_MS = 20_000;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Answer = { result: 'ok' } | { result: 'broken' | 'unknown'; reason: string };

async function ask(url: string, anchor: string): Promise<Answer> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-check)', accept: 'text/html,*/*' },
  });
  if (response.status === 404 || response.status === 410) return { result: 'broken', reason: `HTTP ${response.status}` };
  if (!response.ok) return { result: 'unknown', reason: `HTTP ${response.status}` };
  // GitHub adds the anchors of a rendered file in the browser, so only other sites' can be checked.
  const isHtml = response.headers.get('content-type')?.includes('text/html');
  if (anchor === '' || !isHtml || new URL(url).hostname === 'github.com') {
    await response.body?.cancel();
    return { result: 'ok' };
  }
  const html = await response.text();
  return html.includes(`id="${anchor}"`) || html.includes(`name="${anchor}"`)
    ? { result: 'ok' }
    : { result: 'broken', reason: `no anchor #${anchor}` };
}

async function askTwice(target: string): Promise<Answer> {
  const [url, anchor = ''] = target.split('#', 2);
  let answer: Answer = { result: 'unknown', reason: 'not asked' };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await pause(5000);
    try {
      answer = await ask(url, decodeURIComponent(anchor));
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      const code = cause instanceof Error && 'code' in cause ? String(cause.code) : '';
      // A name that does not exist is a dead link; anything else can be a passing problem.
      answer = { result: code === 'ENOTFOUND' ? 'broken' : 'unknown', reason: code || String(cause) };
    }
    if (answer.result === 'ok') break;
  }
  return answer;
}

async function askAll(targets: string[]): Promise<Map<string, Answer>> {
  const answers = new Map<string, Answer>();
  const queue = [...targets];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let target = queue.shift(); target !== undefined; target = queue.shift()) answers.set(target, await askTwice(target));
  }));
  return answers;
}

function table(title: string, rows: { link: Link; reason: string }[]): string {
  const lines = rows.map(({ link, reason }) => `| ${link.file}:${link.line} | ${link.target.replaceAll('|', '%7C')} | ${reason} |`);
  return [`## ${title}`, '', '| Where | Address | Problem |', '|---|---|---|', ...lines, ''].join('\n');
}

const outside = process.argv.includes('--outside');
const links = collect();
const broken: { link: Link; reason: string }[] = [];
const unknown: { link: Link; reason: string }[] = [];
const elsewhere: Link[] = [];
for (const link of links) {
  const problem = checkInside(link, repository);
  if (problem === 'outside') elsewhere.push(link);
  else if (problem !== null) broken.push({ link, reason: problem });
}

let asked = 0;
if (outside) {
  // Each changelog entry links to its pull request; scripts/changelog.ts checks those links.
  const wanted = elsewhere.filter(link => isCheckable(link.target) && !link.target.startsWith(`${REPOSITORY_URL}/pull/`));
  const targets = [...new Set(wanted.map(link => link.target))];
  asked = targets.length;
  const answers = await askAll(targets);
  for (const link of wanted) {
    const answer = answers.get(link.target);
    if (answer?.result === 'broken') broken.push({ link, reason: answer.reason });
    else if (answer?.result === 'unknown') unknown.push({ link, reason: answer.reason });
  }
}

const report = [
  broken.length > 0 ? table('Broken links', broken) : '',
  unknown.length > 0 ? table('Could not be checked', unknown) : '',
  `${links.length} links in the repository, ${broken.length} broken. ${outside ? `${asked} outside addresses asked.` : 'Outside addresses are checked weekly.'}`,
].filter(Boolean).join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
if (broken.length > 0) process.exitCode = 1;

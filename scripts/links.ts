// Finds the links in the repository's files, and checks those that lead to a file of this
// repository. scripts/check-links.ts runs it.

export const REPOSITORY_URL = 'https://github.com/BudgetGate/soroban-budget-dashboard';
export const SITE_URL = 'https://budgetgate-dashboard.vercel.app';

export interface Link {
  file: string;
  line: number;
  target: string;
}

// Blanks out what matches, keeping line breaks so that line numbers stay right.
function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, match => match.replace(/[^\n]/g, ' '));
}

const FENCE = /^( *)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\2[^\n]*$/gm;
const INLINE_CODE = /(`+)(?!`)[^\n]*?[^`]\1(?!`)/g;
const COMMENT = /<!--[\s\S]*?-->/g;

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

// Drops punctuation that ends the sentence, not the address.
function trimUrl(url: string): string {
  return url.replace(/[.,;:!?*]+$/, '');
}

export function markdownLinks(file: string, markdown: string): Link[] {
  const text = blank(blank(blank(markdown, FENCE), COMMENT), INLINE_CODE);
  const links = new Map<string, Link>();
  const patterns = [
    /\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g, // [text](target "title")
    /^ {0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm, // [name]: target
    /\b(?:href|src)="([^"]+)"/g,
    /(https?:\/\/[^\s<>()"'\]]+)/g, // also covers <https://...>
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const target = pattern === patterns[3] ? trimUrl(match[1]) : match[1];
      const line = lineOf(text, match.index + match[0].indexOf(match[1]));
      links.set(`${line} ${target}`, { file, line, target });
    }
  }
  return [...links.values()];
}

// Names in addresses that only show the form of one, and hosts reserved for examples or this computer.
const PLACEHOLDER = /[<>{}$…]|\\|\/\/(?:[^/]*\.)?(?:example\.(?:com|org|net)|example|test|invalid|localhost)(?=[:/]|$)|\/\/(?:127\.0\.0\.1|\[)|\/(?:owner|your-org|you)\/|\*|\.\.\./;
// Names of formats and the base of an API: they are never opened as a page.
const NOT_A_PAGE = /^http:\/\/www\.w3\.org\/|^https:\/\/api\.github\.com|^https:\/\/fonts\.(?:googleapis|gstatic)\.com|^https?:\/\/$/;

export function isCheckable(url: string): boolean {
  return !PLACEHOLDER.test(url) && !NOT_A_PAGE.test(url);
}

// Every full address in a source file: code, comments, YAML and HTML.
export function sourceLinks(file: string, text: string): Link[] {
  const links: Link[] = [];
  text.split('\n').forEach((content, index) => {
    for (const match of content.matchAll(/https?:\/\/[^\s"'`)\]|,]+/g)) {
      const target = trimUrl(match[0]);
      if (isCheckable(target)) links.push({ file, line: index + 1, target });
    }
  });
  return links;
}

// The anchors GitHub gives a Markdown file: one per heading, a repeated one numbered, and any id.
export function anchorsOf(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  const text = blank(markdown, FENCE);
  for (const match of text.matchAll(/^ {0,3}#{1,6}\s+(.+?)\s*#*$/gm)) {
    const slug = match[1]
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
      .replace(/\s/g, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  for (const match of text.matchAll(/\b(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  return anchors;
}

export interface Repository {
  // Tracked files, with / between folders.
  files: Set<string>;
  read: (file: string) => string;
}

function resolvePath(from: string, target: string): string | null {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null;
    } else if (part !== '' && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function checkFile(repository: Repository, path: string | null, anchor: string): string | null {
  if (path === null) return 'leads out of the repository';
  const isFolder = path === '' || [...repository.files].some(file => file.startsWith(`${path}/`));
  if (!repository.files.has(path) && !isFolder) return `no such file: ${path}`;
  if (anchor === '' || !path.endsWith('.md')) return null;
  return anchorsOf(repository.read(path)).has(anchor.toLowerCase()) ? null : `no heading #${anchor} in ${path}`;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// What is wrong with a link that leads to this repository or the site built from it; null when it
// is right, 'outside' when it leads anywhere else.
export function checkInside(link: Link, repository: Repository): string | null {
  const [address, anchor = ''] = link.target.split('#', 2).map(decode);
  if (address === '') return checkFile(repository, link.file, anchor);
  if (/^(mailto|tel):/.test(address)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(address)) return checkFile(repository, resolvePath(link.file, address.split('?')[0]), anchor);

  const page = /^\/(?:blob|tree)\/main(?:\/(.*))?$/.exec(address.startsWith(REPOSITORY_URL) ? address.slice(REPOSITORY_URL.length) : '');
  if (page) return checkFile(repository, (page[1] ?? '').replace(/\/$/, ''), anchor);
  if (address.startsWith(`${REPOSITORY_URL}/`)) {
    const path = address.slice(REPOSITORY_URL.length);
    const workflow = /^\/actions\/workflows\/([^/]+)/.exec(path);
    if (workflow) return checkFile(repository, `.github/workflows/${workflow[1]}`, '');
    const template = /^\/issues\/new\?(?:.*&)?template=([^&]+)/.exec(path);
    if (template) return checkFile(repository, `.github/ISSUE_TEMPLATE/${template[1]}`, '');
  }
  if (address === SITE_URL || address.startsWith(`${SITE_URL}/`)) {
    const path = address.slice(SITE_URL.length).split('?')[0].replace(/^\//, '');
    if (path === '' || repository.files.has(path) || repository.files.has(`public/${path}`)) return null;
    return `the site has no page /${path}`;
  }
  return 'outside';
}

// Turns the address of a page that shows a file (a GitHub or GitLab file page, a gist) into the
// address of the file itself (#100). People copy the address bar, which is a web page: it does not
// return JSON, and the page host does not let other websites read it.
//
// Checked with real public addresses on 2026-12-22 (Origin: https://budgetgate-dashboard.vercel.app):
// - raw.githubusercontent.com and gist.githubusercontent.com send Access-Control-Allow-Origin: *.
// - github.com/<o>/<r>/raw/... redirects there, but the redirect itself has an empty
//   Access-Control-Allow-Origin, so a browser stops at it; it is rewritten too.
// - raw.githubusercontent.com resolves a branch with "/" in its name (release/1.80 of
//   microsoft/vscode), so a GitHub branch path is passed on as it is.
// - gitlab.com/<p>/-/raw/... sends no Access-Control-Allow-Origin, so a browser cannot read it.
//   GitLab's files API (/api/v4/projects/<p>/repository/files/<f>/raw?ref=<r>) sends "*", so
//   GitLab links are rewritten to it. The API needs the branch apart from the path; the first
//   part after blob/ is taken as the branch, so a branch with "/" in its name cannot be read.
//
// Pure: no request is made here. Other addresses are returned unchanged.

export type SourceLinkForm =
  | 'github-file-page'
  | 'github-raw-redirect'
  | 'github-folder'
  | 'gist'
  | 'gitlab-file-page'
  | 'gitlab-folder'
  | 'raw-token';

export type SourceLink =
  // Not a page link the dashboard knows: used exactly as given.
  | { kind: 'unchanged'; url: string }
  // A page link rewritten to the file. `note` says what to know about the new address.
  | { kind: 'converted'; url: string; form: SourceLinkForm; note: string; tokenRemoved: boolean }
  // A page that cannot point to one file; `message` says what to copy instead.
  | { kind: 'unsupported'; message: string };

export const HISTORY_FILE_NAME = 'history.json';

const GITHUB_HOSTS = new Set(['github.com', 'www.github.com']);
const GITLAB_HOST = 'gitlab.com';

// Query parameters that carry an access token. A raw link copied from a private repository
// carries ?token=; it only works for the person who copied it, and it must not be shown or kept.
const TOKEN_PARAMS = ['token', 'access_token', 'private_token', 'jwt'];

function decodePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

function pathParts(url: URL): string[] {
  return url.pathname.split('/').filter(Boolean);
}

function removeTokens(url: URL): boolean {
  let removed = false;
  for (const name of [...url.searchParams.keys()]) {
    if (TOKEN_PARAMS.includes(name.toLowerCase())) {
      url.searchParams.delete(name);
      removed = true;
    }
  }
  return removed;
}

function githubRaw(owner: string, repo: string, rest: string[]): string {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`;
}

const COMMIT_MESSAGE = 'This is the address of a GitHub commit, not of a file. Open the commit, choose "Browse files", open history.json and copy that address, or use https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<path to history.json>.';
const RELEASE_MESSAGE = 'This is the address of a GitHub release or tag page, not of a file. Open history.json in the tag (its file list, under "Code" with the tag chosen) and copy that address, or use https://raw.githubusercontent.com/<owner>/<repo>/<tag>/<path to history.json>.';
const PULL_MESSAGE = 'This is the address of a pull request. Its files live on the pull request\'s branch, which this address does not name. In "Files changed", open history.json with "View file" and copy that address.';
const GITHUB_PAGE_MESSAGE = 'This is the address of a GitHub page, not of a file. Open history.json on GitHub and copy the address of that page, or the address of its "Raw" button.';
const GIST_MESSAGE = 'This gist address has no owner name. Open the gist and copy the address of its "Raw" button, which starts with https://gist.githubusercontent.com/.';
const GITLAB_PAGE_MESSAGE = 'This is the address of a GitLab page, not of a file. Open history.json on GitLab and copy the address of that page.';

function convertGithub(url: URL): SourceLink | null {
  const parts = pathParts(url);
  // owner/repo alone is the repository shorthand, which parseDataSource handles.
  if (parts.length <= 2) return null;
  const [owner, repo, kind, ...rest] = parts;
  switch (kind) {
    case 'blob':
      if (rest.length < 2) return { kind: 'unsupported', message: GITHUB_PAGE_MESSAGE };
      return {
        kind: 'converted',
        url: githubRaw(owner, repo, rest),
        form: 'github-file-page',
        note: 'This was the address of a GitHub file page. The dashboard reads the file itself from raw.githubusercontent.com.',
        tokenRemoved: false,
      };
    case 'raw':
      if (rest.length < 2) return { kind: 'unsupported', message: GITHUB_PAGE_MESSAGE };
      return {
        kind: 'converted',
        url: githubRaw(owner, repo, rest),
        form: 'github-raw-redirect',
        note: 'This GitHub address forwards to raw.githubusercontent.com, and browsers do not let other websites follow that step. The dashboard reads the file there directly.',
        tokenRemoved: false,
      };
    case 'tree': {
      if (rest.length < 1) return { kind: 'unsupported', message: GITHUB_PAGE_MESSAGE };
      return {
        kind: 'converted',
        url: githubRaw(owner, repo, [...rest, HISTORY_FILE_NAME]),
        form: 'github-folder',
        note: `This was the address of a GitHub folder. The dashboard reads ${HISTORY_FILE_NAME} in it.`,
        tokenRemoved: false,
      };
    }
    case 'commit':
    case 'commits':
      return { kind: 'unsupported', message: COMMIT_MESSAGE };
    case 'releases':
    case 'tags':
      return { kind: 'unsupported', message: RELEASE_MESSAGE };
    case 'pull':
    case 'pulls':
      return { kind: 'unsupported', message: PULL_MESSAGE };
    default:
      return { kind: 'unsupported', message: GITHUB_PAGE_MESSAGE };
  }
}

function convertRawGithub(url: URL): SourceLink | null {
  const copy = new URL(url.href);
  if (!removeTokens(copy)) return null;
  return {
    kind: 'converted',
    url: copy.href,
    form: 'raw-token',
    note: 'The link held an access token, which was removed: it is not shown or kept. A token-free link only works for a public repository; a file in a private repository will not be found.',
    tokenRemoved: true,
  };
}

function convertGist(url: URL): SourceLink | null {
  const parts = pathParts(url);
  if (parts.length === 0) return null;
  if (parts.length === 1) return { kind: 'unsupported', message: GIST_MESSAGE };
  const [user, id, kind, ...rest] = parts;
  if (kind !== undefined && kind !== 'raw') return { kind: 'unsupported', message: GIST_MESSAGE };
  const tail = kind === 'raw' ? ['raw', ...rest] : ['raw'];
  return {
    kind: 'converted',
    url: `https://gist.githubusercontent.com/${user}/${id}/${tail.join('/')}`,
    form: 'gist',
    note: rest.length > 0
      ? 'This was a gist page address. The dashboard reads the file from gist.githubusercontent.com.'
      : 'This was a gist page address. The dashboard reads the gist\'s first file from gist.githubusercontent.com; for another file, copy the address of its "Raw" button.',
    tokenRemoved: false,
  };
}

function gitlabApi(project: string[], ref: string, path: string[]): string | null {
  const projectPath = project.map(decodePart);
  const filePath = path.map(decodePart);
  const decodedRef = decodePart(ref);
  if (projectPath.includes(null) || filePath.includes(null) || decodedRef === null) return null;
  const id = encodeURIComponent(projectPath.join('/'));
  const file = encodeURIComponent(filePath.join('/'));
  return `https://gitlab.com/api/v4/projects/${id}/repository/files/${file}/raw?ref=${encodeURIComponent(decodedRef)}`;
}

function convertGitlab(url: URL): SourceLink | null {
  const parts = pathParts(url);
  const dash = parts.indexOf('-');
  if (dash < 2) return null;
  const project = parts.slice(0, dash);
  const [kind, ref, ...rest] = parts.slice(dash + 1);
  const branchNote = ' The first part after the page type is read as the branch: for a branch with "/" in its name, put the commit SHA in the link instead.';
  if ((kind === 'blob' || kind === 'raw') && ref && rest.length > 0) {
    const api = gitlabApi(project, ref, rest);
    if (!api) return { kind: 'unsupported', message: GITLAB_PAGE_MESSAGE };
    return {
      kind: 'converted',
      url: api,
      form: 'gitlab-file-page',
      note: `This was a GitLab file address. GitLab does not let other websites read its file pages, so the dashboard reads the file through GitLab's files API.${branchNote}`,
      tokenRemoved: false,
    };
  }
  if (kind === 'tree' && ref) {
    const api = gitlabApi(project, ref, [...rest, HISTORY_FILE_NAME]);
    if (!api) return { kind: 'unsupported', message: GITLAB_PAGE_MESSAGE };
    return {
      kind: 'converted',
      url: api,
      form: 'gitlab-folder',
      note: `This was a GitLab folder address. The dashboard reads ${HISTORY_FILE_NAME} in it through GitLab's files API.${branchNote}`,
      tokenRemoved: false,
    };
  }
  return { kind: 'unsupported', message: GITLAB_PAGE_MESSAGE };
}

export function convertSourceLink(input: string): SourceLink {
  const trimmed = input.trim();
  if (!/^https?:\/\//i.test(trimmed)) return { kind: 'unchanged', url: input };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { kind: 'unchanged', url: input };
  }
  const host = url.hostname.toLowerCase();
  let link: SourceLink | null = null;
  if (GITHUB_HOSTS.has(host)) link = convertGithub(url);
  else if (host === 'raw.githubusercontent.com') link = convertRawGithub(url);
  else if (host === 'gist.github.com') link = convertGist(url);
  else if (host === GITLAB_HOST) link = convertGitlab(url);
  return link ?? { kind: 'unchanged', url: input };
}

// A note for a file that was not found on a host that answers "not found" for private files too.
export function notFoundHint(address: string): string | null {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host === 'raw.githubusercontent.com' || host === 'gist.githubusercontent.com' || host === GITLAB_HOST) {
    return 'The file is not at this address, or it is in a private repository: GitHub and GitLab answer "not found" for both. The dashboard reads public files only, without signing in.';
  }
  return null;
}

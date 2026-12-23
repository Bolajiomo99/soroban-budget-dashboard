import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

const COMMIT = /^[0-9a-f]{7,40}$/i;

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

// The commit the site is built from: the one the build was given (BUDGETGATE_COMMIT, used by the
// Dockerfile, or the one Vercel sets), else the checked-out one. null when neither is known, such as
// in a source archive; an archive unpacked inside another repository must not get that one's commit.
export function buildCommit(root: string, env: Record<string, string | undefined>): string | null {
  for (const given of [env.BUDGETGATE_COMMIT, env.VERCEL_GIT_COMMIT_SHA]) {
    if (given && COMMIT.test(given)) return given.toLowerCase();
  }
  try {
    if (realpathSync(git(root, 'rev-parse', '--show-toplevel')) !== realpathSync(root)) return null;
    const head = git(root, 'rev-parse', 'HEAD');
    return COMMIT.test(head) ? head : null;
  } catch {
    return null;
  }
}

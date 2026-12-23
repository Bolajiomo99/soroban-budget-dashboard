import { parseDataSource } from './api';

export interface SourceHint {
  // Translation key, or null when the field is empty.
  key: string | null;
  vars?: Record<string, string>;
  // Tone for the message: ok (recognised) or error (wrong).
  tone: 'ok' | 'error';
}

function githubParts(input: string): string[] {
  return input.slice('github://'.length).split(/[/?#]/).filter(Boolean);
}

// What the data source field can say about its input while it is being typed (#106). It does not
// fetch or change anything; the real checks still happen when the source is applied.
export function sourceHint(input: string): SourceHint {
  const trimmed = input.trim();
  if (trimmed === '') return { key: null, tone: 'ok' };

  if (/^http:\/\//i.test(trimmed)) {
    return { key: 'source.hintHttp', vars: { https: trimmed.replace(/^http:\/\//i, 'https://') }, tone: 'error' };
  }

  if (trimmed.startsWith('github://')) {
    const parts = githubParts(trimmed);
    if (parts.length < 4) {
      const missing = parts.length === 0 ? 'owner' : parts.length === 1 ? 'repo' : parts.length === 2 ? 'branch' : 'path';
      return { key: 'source.hintGithubIncomplete', vars: { part: missing }, tone: 'error' };
    }
    return { key: 'source.hintGithub', vars: { owner: parts[0], repo: parts[1] }, tone: 'ok' };
  }

  try {
    const resolved = parseDataSource(trimmed);
    if (resolved.shorthand && resolved.owner && resolved.repo) {
      return { key: 'source.hintRepo', vars: { owner: resolved.owner, repo: resolved.repo }, tone: 'ok' };
    }
    return { key: 'source.hintUrl', tone: 'ok' };
  } catch {
    return { key: 'source.hintInvalid', tone: 'error' };
  }
}

import { describe, expect, it } from 'vitest';
import { sourceHint } from './sourceHint';

describe('sourceHint', () => {
  it('explains http:// and offers the https form', () => {
    const hint = sourceHint('http://example.com/history.json');
    expect(hint.key).toBe('source.hintHttp');
    expect(hint.tone).toBe('error');
    expect(hint.vars?.https).toBe('https://example.com/history.json');
  });

  it('names the missing part of an incomplete github:// address', () => {
    expect(sourceHint('github://')).toMatchObject({ key: 'source.hintGithubIncomplete', vars: { part: 'owner' } });
    expect(sourceHint('github://owner')).toMatchObject({ key: 'source.hintGithubIncomplete', vars: { part: 'repo' } });
    expect(sourceHint('github://owner/repo')).toMatchObject({ key: 'source.hintGithubIncomplete', vars: { part: 'branch' } });
    expect(sourceHint('github://owner/repo/main')).toMatchObject({ key: 'source.hintGithubIncomplete', vars: { part: 'path' } });
  });

  it('recognises repositories, github:// and https:// addresses', () => {
    expect(sourceHint('owner/repo')).toMatchObject({ key: 'source.hintRepo', tone: 'ok' });
    expect(sourceHint('https://github.com/owner/repo')).toMatchObject({ key: 'source.hintRepo', tone: 'ok' });
    expect(sourceHint('github://owner/repo/main/history.json')).toMatchObject({ key: 'source.hintGithub', tone: 'ok' });
    expect(sourceHint('https://example.com/history.json')).toMatchObject({ key: 'source.hintUrl', tone: 'ok' });
  });

  it('is empty for an empty field and an error for other input', () => {
    expect(sourceHint('   ').key).toBeNull();
    expect(sourceHint('not a source')).toMatchObject({ key: 'source.hintInvalid', tone: 'error' });
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { docProblems } from './check-docs.ts';
import { workflowProblems } from './check-workflows.ts';

const SHA = 'a'.repeat(40);

describe('docProblems', () => {
  it('accepts ordinary text, and does not read code, addresses or link targets', () => {
    expect(docProblems('a.md', '# Title\n\n## Use GitHub\n\nSee [the file](github/json.md) at https://github.com/a and `github  json`.\n\n```bash\ngithub recieve\n```\n')).toEqual([]);
  });

  it.each([
    ['a misspelled word', 'We recieve it.', /misspelled: receive/],
    ['a repeated word', 'It is the the file.', /"the" is repeated/],
    ['a name written differently', 'Open Github now.', /written GitHub/],
    ['a space at the end', 'Text ', /space at the end/],
    ['a code block without a language', '```\nx\n```', /needs a language/],
    ['a code block that is not closed', '```bash\nx', /not closed/],
    ['a skipped heading level', '# A\n\n### B', /level 3 follows level 1/],
    ['a second title', '# A\n\n# B', /second title/],
    ['a link text that says nothing', 'Click [here](x.md).', /where the link leads/],
  ])('reports %s', (_name, markdown, message) => {
    expect(docProblems('a.md', markdown).join('\n')).toMatch(message);
  });
});

describe('workflowProblems', () => {
  const workflow = (steps: string, permissions = 'permissions:\n  contents: read\n') => `on: push\n${permissions}jobs:\n  a:\n    steps:\n${steps}`;
  const checkout = `    - uses: actions/checkout@${SHA} # v7.0.1\n      with:\n        persist-credentials: false\n`;

  it('accepts pinned actions, digests and local actions', () => {
    expect(workflowProblems('w.yml', workflow(`${checkout}    - name: x\n      uses: a/b@${SHA} # v1\n    - uses: ./local\n    - uses: docker://a@sha256:${'b'.repeat(64)}\n`))).toEqual([]);
  });

  it.each([
    ['a tag', workflow('    - uses: a/b@v1\n'), /not pinned to a full commit/],
    ['a short commit', workflow('    - uses: a/b@abc1234 # v1\n'), /not pinned to a full commit/],
    ['a commit without its version', workflow(`    - uses: a/b@${SHA}\n`), /needs its version/],
    ['an image without a digest', workflow('    - uses: docker://a:1\n'), /not pinned to a digest/],
    ['missing permissions', workflow(checkout, ''), /no permissions/],
    ['a token with every permission', workflow(checkout, 'permissions: write-all\n'), /name each permission/],
    ['a checkout that keeps the token', workflow(`    - uses: actions/checkout@${SHA} # v7\n${checkout}`), /w\.yml:7: checkout keeps the token/],
  ])('reports %s', (_name, yaml, message) => {
    expect(workflowProblems('w.yml', yaml).join('\n')).toMatch(message);
  });
});

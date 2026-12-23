// Checks what actionlint does not: every action is pinned to a full commit, and every workflow
// limits its token.
//
//   node scripts/check-workflows.ts
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FOLDER = '.github/workflows';

export function workflowProblems(file: string, yaml: string): string[] {
  const problems: string[] = [];
  const lines = yaml.replaceAll('\r\n', '\n').split('\n');
  if (!/^permissions:/m.test(yaml)) problems.push(`${file}: no permissions for the whole workflow`);
  if (/^\s*permissions:\s*(?:write-all|read-all)/m.test(yaml)) problems.push(`${file}: name each permission instead of write-all or read-all`);
  lines.forEach((line, index) => {
    const problem = (text: string) => problems.push(`${file}:${index + 1}: ${text}`);
    const uses = /^\s*(?:- )?uses:\s*["']?([^\s"'#]+)["']?\s*(#.*)?$/.exec(line);
    if (!uses) {
      if (/^\s*(?:- )?uses:/.test(line)) problem('could not read this "uses" line');
      return;
    }
    const [, action, comment = ''] = uses;
    if (action.startsWith('./')) return;
    if (action.startsWith('docker://')) {
      if (!/@sha256:[0-9a-f]{64}$/.test(action)) problem(`${action} is not pinned to a digest`);
      return;
    }
    if (!/@[0-9a-f]{40}$/.test(action)) problem(`${action} is not pinned to a full commit`);
    else if (!/^# v\d/.test(comment)) problem(`${action} needs its version in a comment, as in "# v7.0.1"`);
    if (action.startsWith('actions/checkout@')) {
      // The step's own lines: those indented deeper than its dash.
      const start = lines.slice(0, index + 1).findLastIndex(candidate => /^\s*- /.test(candidate));
      const indent = lines[start].indexOf('-');
      const rest = lines.slice(start + 1);
      const end = rest.findIndex(candidate => candidate.trim() !== '' && candidate.search(/\S/) <= indent);
      const step = rest.slice(0, end < 0 ? undefined : end).join('\n');
      if (!/persist-credentials:\s*false/.test(step)) problem('checkout keeps the token in the Git settings; add persist-credentials: false');
    }
  });
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const files = readdirSync(FOLDER).filter(name => /\.ya?ml$/.test(name)).map(name => join(FOLDER, name));
  const problems = files.flatMap(file => workflowProblems(file, readFileSync(file, 'utf8')));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
  else console.log(`${files.length} workflows, no problems.`);
}

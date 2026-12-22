// Checks the spelling and style of the Markdown files with a small set of rules, each chosen so
// that a finding is a mistake. It is not a dictionary: a word it does not know passes.
//
//   node scripts/check-docs.ts
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Names with one right spelling.
const NAMES = ['GitHub', 'GitLab', 'JavaScript', 'TypeScript', 'Node.js', 'Vercel', 'Soroban', 'Stellar', 'Dependabot', 'Lighthouse', 'Chromium', 'Netlify', 'Cloudflare', 'Markdown', 'Playwright', 'Vitest', 'Recharts', 'ClamAV', 'PNG', 'CSV', 'JSON', 'HTML', 'YAML'];

const MISSPELLED: Record<string, string> = {
  accomodate: 'accommodate', acheive: 'achieve', adress: 'address', agressive: 'aggressive', alot: 'a lot', apparant: 'apparent',
  arguement: 'argument', begining: 'beginning', beleive: 'believe', calender: 'calendar', charachter: 'character', commited: 'committed',
  comparision: 'comparison', compatability: 'compatibility', concious: 'conscious', consistant: 'consistent', dependancy: 'dependency',
  dependancies: 'dependencies', definately: 'definitely', enviroment: 'environment', existance: 'existence', explicitely: 'explicitly',
  follwing: 'following', funtion: 'function', futher: 'further', guage: 'gauge', heirarchy: 'hierarchy', immediatly: 'immediately',
  independant: 'independent', infomation: 'information', instace: 'instance', langauge: 'language', lenght: 'length', maintainance: 'maintenance',
  managment: 'management', mesage: 'message', neccessary: 'necessary', necesary: 'necessary', occured: 'occurred', occurence: 'occurrence',
  occuring: 'occurring', ommit: 'omit', paramater: 'parameter', persistant: 'persistent', posible: 'possible', prefered: 'preferred',
  privelege: 'privilege', recieve: 'receive', recomend: 'recommend', refered: 'referred', relevent: 'relevant', repositry: 'repository',
  reponse: 'response', seperate: 'separate', seperately: 'separately', similiar: 'similar', succesful: 'successful', successfull: 'successful',
  suport: 'support', teh: 'the', threshhold: 'threshold', transfered: 'transferred', truely: 'truly', unkown: 'unknown', untill: 'until',
  usefull: 'useful', visable: 'visible', wether: 'whether', wich: 'which', writting: 'writing',
};

// Headings that skip a level, a second title, code without a language, and so on.
export function docProblems(file: string, markdown: string): string[] {
  const problems: string[] = [];
  const lines = markdown.split('\n');
  let fence = '';
  let level = 0;
  let previousWord = '';

  lines.forEach((line, index) => {
    const problem = (text: string) => problems.push(`${file}:${index + 1}: ${text}`);
    if (/[ \t]\r?$/.test(line) && !/\S {2}$/.test(line)) problem('space at the end of the line');

    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark && (fence === '' || (mark[1].startsWith(fence) && mark[2].trim() === ''))) {
      if (fence === '' && mark[2].trim() === '') problem('a code block needs a language, or "text"');
      fence = fence === '' ? mark[1] : '';
      previousWord = '';
      return;
    }
    if (fence !== '') return;

    const heading = /^(#{1,6})(\s*)(.*)$/.exec(line);
    if (heading && heading[2] !== '') {
      const next = heading[1].length;
      if (next === 1 && level > 0) problem('a second title; use ##');
      else if (level > 0 && next > level + 1) problem(`heading level ${next} follows level ${level}`);
      if (/[.:]$/.test(heading[3])) problem('a heading ends without a full stop or colon');
      level = next;
    } else if (heading && /^#{2,}\w/.test(line)) problem('a heading needs a space after #');

    if (/\[(?:here|click here|this link)\]\(/i.test(line)) problem('a link text must say where the link leads');

    // Only prose: no code, addresses, HTML tags or link targets.
    const prose = line
      .replace(/(`+)(?!`).*?[^`]\1(?!`)/g, ' ` ')
      .replace(/\]\([^)]*\)/g, ']')
      .replace(/<[^>]+>/g, ' ` ')
      .replace(/\S*(?:\/\/|\.(?:com|io|app|org|md|json|yml|tsx?|mjs|js|html|css)\b)\S*/g, ' ` ');
    for (const name of NAMES) {
      for (const match of prose.matchAll(new RegExp(`(?<![\\w./@-])${name.replaceAll('.', '\\.')}(?![\\w/-])`, 'gi'))) {
        if (match[0] !== name) problem(`"${match[0]}" is written ${name}`);
      }
    }
    if (prose.trim() === '') previousWord = '';
    for (const match of prose.matchAll(/[\p{L}'’]+|[^\p{L}'’\s]+/gu)) {
      const word = match[0].toLowerCase();
      if (Object.hasOwn(MISSPELLED, word)) problem(`"${match[0]}" is misspelled: ${MISSPELLED[word]}`);
      if (word === previousWord && /^\p{L}{2,}$/u.test(word) && !['had', 'that'].includes(word)) problem(`"${match[0]}" is repeated`);
      previousWord = word;
    }
  });
  if (fence !== '') problems.push(`${file}: a code block is not closed`);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.md'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const problems = files.flatMap(file => docProblems(file, readFileSync(file, 'utf8')));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
  else console.log(`${files.length} Markdown files, no problems.`);
}

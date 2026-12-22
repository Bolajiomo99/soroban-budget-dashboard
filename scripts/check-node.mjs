import { readFileSync } from 'node:fs';

const requiredMajor = 24;
const current = process.versions.node;
const major = Number(current.split('.')[0]);

if (!Number.isInteger(major) || major < requiredMajor) {
  const nvmrc = readFileSync(new URL('../.nvmrc', import.meta.url), 'utf8').trim();
  console.error(
    `Unsupported Node.js version: ${current}. ` +
    `This project requires Node.js ${nvmrc} or newer (CI uses Node 24). ` +
    `Switch with "nvm use ${nvmrc}" or install Node ${nvmrc}+.`
  );
  process.exit(1);
}

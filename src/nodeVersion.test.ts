import { describe, expect, it } from 'vitest';

async function read(path: string): Promise<string> {
  // @ts-ignore - node types are installed but app tsconfig omits node in types
  const fs = await import('node:fs/promises');
  return fs.readFile(path, 'utf8');
}

describe('Node version guard', () => {
  it('declares the same Node major in .nvmrc, package.json engines, CI, and CONTRIBUTING', async () => {
    const nvmrc = (await read('.nvmrc')).trim();
    const pkg = JSON.parse(await read('package.json')) as { engines?: { node?: string }; scripts?: Record<string, string> };
    const ci = await read('.github/workflows/ci.yml');
    const contributing = await read('CONTRIBUTING.md');

    expect(nvmrc).toBe('24');
    expect(pkg.engines?.node).toBe('>=24');
    expect(pkg.scripts?.['check:node']).toBe('node scripts/check-node.mjs');
    for (const script of ['dev', 'build', 'lint', 'preview', 'test', 'test:coverage']) {
      expect(pkg.scripts?.[script]).toContain('npm run check:node');
    }
    expect(ci).toContain("node-version: '24.x'");
    expect(contributing).toContain('.nvmrc');
    expect(contributing).toContain('>=24');
  });

  it('check-node script fails with a clear message on unsupported Node', async () => {
    const script = await read('scripts/check-node.mjs');
    expect(script).toContain('Unsupported Node.js version');
    expect(script).toContain('requires Node.js');
    expect(script).toContain('nvm use');
  });
});

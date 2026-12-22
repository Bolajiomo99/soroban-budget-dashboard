import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/index.css', 'utf8');
const script = readFileSync('scripts/subset-fonts.py', 'utf8');
const licence = readFileSync('public/licenses/JetBrainsMono-OFL.txt', 'utf8');

const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(match => match[1]);
const webFaces = faces.filter(face => face.includes('url('));

describe('the fonts', () => {
  it('come from this site, show text at once and are the two weights the page uses', () => {
    expect(css).not.toMatch(/@import\s+url|https?:\/\//);
    expect(webFaces).toHaveLength(2);
    expect(webFaces.map(face => /font-weight: (\d+)/.exec(face)?.[1])).toEqual(['400', '700']);
    for (const face of webFaces) {
      expect(face).toMatch(/url\('\.\/assets\/fonts\/[\w-]+\.woff2'\)/);
      expect(face).toContain('font-display: swap');
    }
  });

  it('declare the characters the files were made with', () => {
    const made = /UNICODES = "([^"]+)"/.exec(script)?.[1];
    expect(made).toBeTruthy();
    for (const face of webFaces) expect(/unicode-range: ([^;]+);/.exec(face)?.[1]).toBe(made);
  });

  it('come with their licence', () => {
    expect(licence).toContain('The JetBrains Mono Project Authors');
    expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });
});

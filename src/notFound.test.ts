import { afterEach, describe, expect, it } from 'vitest';
import page from '../404.html?raw';
import script from '../public/not-found.js?raw';
import { sourceFromSearch } from './api';

// Runs the page's own script on the page's own HTML at an address.
function open(path: string): Document {
  window.history.pushState(null, '', path);
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? '';
  // The script is a plain file for the browser, so there is nothing to import.
  new Function(script)();
  return document;
}
const offer = () => document.getElementById('open-repository') as HTMLElement;

afterEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('404.html', () => {
  it('works without its script: links to the start page and the docs, and a hint for the way back', () => {
    document.body.innerHTML = page;
    const links = [...document.querySelectorAll('a')].filter(link => !link.closest('[hidden]')).map(link => link.getAttribute('href'));
    expect(links).toContain('/');
    expect(links).toContain('https://budgetgate.github.io/docs/dashboard/');
    expect(document.getElementById('back-hint')?.hidden).toBe(false);
    expect(document.getElementById('go-back')?.hidden).toBe(true);
    expect(page).not.toMatch(/<script(?![^>]*\ssrc=)|\sstyle=|\son\w+=/);
  });

  it.each([
    ['/owner/repo', 'owner/repo'],
    ['/BudgetGate/soroban.budget_core/', 'BudgetGate/soroban.budget_core'],
  ])('offers to open %s', (path, repository) => {
    open(path);
    expect(offer().hidden).toBe(false);
    expect(document.getElementById('repository-name')?.textContent).toBe(repository);
    const href = document.getElementById('repository-link')?.getAttribute('href') ?? '';
    expect(sourceFromSearch(new URL(href, 'https://site.test').search)).toBe(repository);
  });

  it.each(['/nope', '/a/b/c', '/assets/main.js', '/histories/x.json', '/-owner/repo', '/a%3Cb/c', '/owner/%22x'])('offers nothing for %s', path => {
    open(path);
    expect(offer().hidden).toBe(true);
  });
});

describe('sourceFromSearch', () => {
  it.each([
    ['', ''],
    ['?source=owner/repo', 'owner/repo'],
    ['?source=owner%2Frepo&x=1', 'owner/repo'],
    ['?source=https://github.com/owner/repo', ''],
    ['?source=https://example.com/h.json?token=x', ''],
    ['?source=javascript:alert(1)', ''],
    ['?source=owner', ''],
  ])('%j -> %j', (search, source) => {
    expect(sourceFromSearch(search)).toBe(source);
  });
});

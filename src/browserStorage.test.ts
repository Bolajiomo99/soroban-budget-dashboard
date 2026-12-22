import { beforeEach, describe, expect, it } from 'vitest';
import { clearStoredItems, STORED, storedItems } from './browserStorage';
import { dictionaries } from './i18n/core';

const code = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '!./browserStorage.ts', '../public/*.js'], {
  query: '?raw', import: 'default', eager: true,
});

describe('what the site keeps in the browser', () => {
  beforeEach(() => window.localStorage.clear());

  it('lists every key the code uses, and no key it does not use', () => {
    const used = new Set<string>();
    for (const text of Object.values(code)) {
      for (const match of text.matchAll(/['"`]((?:budgetgate\.|soroban-budget-dashboard:)[^'"`$]*)/g)) used.add(match[1]);
    }
    used.delete('budgetgate.github.io'); // the docs' address
    expect([...used].sort()).toEqual(STORED.map(item => item.key).sort());
  });

  it('uses no other kind of storage', () => {
    for (const [file, text] of Object.entries(code)) {
      expect(text, file).not.toMatch(/sessionStorage|indexedDB|document\.cookie|\bcaches\.|serviceWorker/);
    }
  });

  it('has a text for each kind in every language', () => {
    for (const language of Object.values(dictionaries)) {
      for (const id of [...STORED.map(item => item.id), 'other']) expect(language[`privacy.stored.${id}`]).toBeTruthy();
    }
  });

  it('deletes everything of this site, says what it was, and leaves the rest alone', () => {
    window.localStorage.setItem('budgetgate.theme', 'light');
    window.localStorage.setItem('soroban-budget-dashboard:commit-notes:a', '{}');
    window.localStorage.setItem('soroban-budget-dashboard:commit-notes:b', '{}');
    window.localStorage.setItem('budgetgate.something-old', '1');
    window.localStorage.setItem('another-site', 'x');
    expect(clearStoredItems()).toEqual([{ id: 'notes', count: 2 }, { id: 'theme', count: 1 }, { id: 'other', count: 1 }]);
    expect(storedItems()).toEqual([]);
    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.getItem('another-site')).toBe('x');
  });
});

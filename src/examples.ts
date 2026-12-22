// Real, public histories a visitor can open from the sample note (#104). The addresses are defined
// once, in examples.json, which the weekly check (scripts/check-examples.mjs) reads as well. Every
// number in the texts was read from the file at that address; nothing here is invented.
import data from './examples.json';

export interface LiveExample {
  id: string;
  title: string;
  // owner/repo on GitHub, linked while the example is shown.
  repository: string;
  // A raw.githubusercontent.com address: public, no rate limit, readable from other websites.
  source: string;
  // One sentence on what the example shows.
  summary: string;
  // What to look at, shown while the example is open until the reader closes it.
  guide: string[];
}

export const LIVE_EXAMPLES: readonly LiveExample[] = data.examples;

// ?example=<id> opens an example directly, so the README and the docs can link to it.
export const EXAMPLE_PARAM = 'example';

export const EXAMPLE_GUIDE_KEY = 'soroban-budget-dashboard:example-guide-closed';

export function exampleById(id: string | null | undefined): LiveExample | null {
  return LIVE_EXAMPLES.find(example => example.id === id) ?? null;
}

export function exampleForSource(source: string): LiveExample | null {
  return LIVE_EXAMPLES.find(example => example.source === source) ?? null;
}

export function exampleFromSearch(search: string): LiveExample | null {
  return exampleById(new URLSearchParams(search).get(EXAMPLE_PARAM));
}

// The page address with ?example=<id>, or without it for null; other parameters are kept.
export function searchWithExample(search: string, example: LiveExample | null): string {
  const params = new URLSearchParams(search);
  if (example) params.set(EXAMPLE_PARAM, example.id);
  else params.delete(EXAMPLE_PARAM);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function repositoryUrl(example: LiveExample): string {
  return `https://github.com/${example.repository}`;
}

export function loadGuideClosed(): boolean {
  try {
    return window.localStorage.getItem(EXAMPLE_GUIDE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveGuideClosed(closed: boolean): void {
  try {
    if (closed) window.localStorage.setItem(EXAMPLE_GUIDE_KEY, '1');
    else window.localStorage.removeItem(EXAMPLE_GUIDE_KEY);
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
}

// What the site keeps in this browser, all of it in localStorage (#168). src/browserStorage.test.ts
// fails when the code uses a key that is not listed here.

export interface StoredKind {
  // The text is privacy.stored.<id> in i18n/privacy.ts.
  id: string;
  key: string;
  // The key is followed by the data source it belongs to.
  perSource?: boolean;
}

export const STORED: StoredKind[] = [
  { id: 'recent', key: 'budgetgate.recentDataSources.v1' },
  { id: 'notes', key: 'soroban-budget-dashboard:commit-notes:', perSource: true },
  { id: 'muted', key: 'budgetgate.mutedAlerts.v1' },
  { id: 'thresholds', key: 'budgetgate.thresholds.v1' },
  { id: 'sort', key: 'soroban-budget-dashboard:function-sort:', perSource: true },
  { id: 'grouping', key: 'soroban-budget-dashboard:function-grouping:', perSource: true },
  { id: 'theme', key: 'budgetgate.theme' },
  { id: 'language', key: 'budgetgate.language.v1' },
  { id: 'numbers', key: 'budgetgate.numberDisplay.v1' },
  { id: 'times', key: 'budgetgate.timeDisplay.v1' },
  { id: 'axes', key: 'budgetgate.axisModes' },
  { id: 'changes', key: 'soroban-budget-dashboard:change-mode' },
  { id: 'guide', key: 'soroban-budget-dashboard:guide-open' },
  { id: 'shortcuts', key: 'budgetgate.shortcuts.enabled' },
  { id: 'exampleGuide', key: 'soroban-budget-dashboard:example-guide-closed' },
  { id: 'setup', key: 'soroban-budget-dashboard:setup-closed' },
  { id: 'newsRead', key: 'budgetgate.newsRead.v1' },
];

// Also covers a key an older version of the site wrote.
const PREFIXES = ['budgetgate.', 'soroban-budget-dashboard:'];

export interface StoredItem {
  id: string;
  count: number;
}

function ownKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key !== null && PREFIXES.some(prefix => key.startsWith(prefix))) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

// What is stored now, by kind, in the order of STORED; 'other' is a key no longer in use.
export function storedItems(): StoredItem[] {
  const counts = new Map<string, number>();
  for (const key of ownKeys()) {
    const kind = STORED.find(item => (item.perSource ? key.startsWith(item.key) : key === item.key));
    const id = kind?.id ?? 'other';
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...STORED.map(item => item.id), 'other'].flatMap(id => {
    const count = counts.get(id);
    return count === undefined ? [] : [{ id, count }];
  });
}

// Deletes all of it and returns what it was. Another site's data on the same host stays.
export function clearStoredItems(): StoredItem[] {
  const items = storedItems();
  try {
    for (const key of ownKeys()) window.localStorage.removeItem(key);
  } catch {
    // Storage is blocked, so nothing was stored either.
  }
  return items;
}

// Which changelog entries this reader has read, kept only in this browser.
import type { NewsEntry } from './newsEntry';

export const NEWS_STORAGE_KEY = 'budgetgate.newsRead.v1';

// Entries of one pull request on one day are read together.
function keyOf(entry: NewsEntry): string {
  return `${entry.date}#${entry.pr}`;
}

export function unreadNews(news: NewsEntry[]): NewsEntry[] {
  let read: unknown = [];
  try {
    read = JSON.parse(window.localStorage.getItem(NEWS_STORAGE_KEY) ?? '[]');
  } catch {
    // Blocked or damaged storage: nothing is known to have been read.
  }
  return Array.isArray(read) ? news.filter(entry => !read.includes(keyOf(entry))) : news;
}

// Only the entries the site carries are kept, so the list does not grow.
export function markNewsRead(news: NewsEntry[]): void {
  try {
    window.localStorage.setItem(NEWS_STORAGE_KEY, JSON.stringify([...new Set(news.map(keyOf))]));
  } catch {
    // Storage can be blocked; the entries are then hidden until the page is closed.
  }
}

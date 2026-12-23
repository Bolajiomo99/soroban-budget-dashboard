import type { NewsEntry } from './newsEntry';

// Filled in by vite.config.ts when the site is built.
declare const __BUILD_COMMIT__: string | null;
declare const __NEWS__: NewsEntry[];

// The commit the site was built from; null when the build had no Git information.
export const BUILD_COMMIT: string | null = __BUILD_COMMIT__;
// The newest entries of CHANGELOG.md, newest first.
export const NEWS: NewsEntry[] = __NEWS__;

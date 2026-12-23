import { useEffect, useState } from 'react';

const CHECK_EVERY_MS = 15 * 60 * 1000;
// Switching between tabs does not ask again within this time.
const MIN_GAP_MS = 60 * 1000;

// The commit of the site that is deployed now; null when it cannot be told.
async function deployedCommit(): Promise<string | null> {
  try {
    const response = await fetch('/version.json', { cache: 'no-store' });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const commit = typeof body === 'object' && body !== null && 'commit' in body ? body.commit : null;
    return typeof commit === 'string' && commit !== '' ? commit : null;
  } catch {
    return null;
  }
}

// Whether another version was deployed while the page was open. It asks this site only, while the
// page is visible, and not at all when the page does not know its own version.
export function useNewVersion(commit: string | null): boolean {
  const [found, setFound] = useState(false);

  useEffect(() => {
    if (commit === null || found) return;
    let current = true;
    let lastCheck = Date.now();
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP_MS) return;
      lastCheck = Date.now();
      const deployed = await deployedCommit();
      if (current && deployed !== null && deployed !== commit) setFound(true);
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [commit, found]);

  return found;
}

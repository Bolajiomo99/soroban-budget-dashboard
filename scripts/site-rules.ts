// vercel.json's headers and redirects, for `npm run preview` (vite.config.ts), so that a local
// preview answers as the deployed site does.
export interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
  redirects: { source: string; destination: string; permanent: boolean }[];
}

// As on Vercel, a path gets the headers of every rule whose source matches it.
export function headersFor(config: VercelConfig, path: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const rule of config.headers) {
    if (!new RegExp(`^${rule.source}$`).test(path)) continue;
    for (const { key, value } of rule.headers) headers.set(key, value);
  }
  return headers;
}

// Reads the two forms vercel.json uses: a plain path, and one ending in /:path* (that path and
// everything below it). Vercel answers 308 for a permanent redirect and 307 for another.
export function redirectFor(config: VercelConfig, path: string): { status: number; location: string } | null {
  for (const { source, destination, permanent } of config.redirects) {
    const base = source.replace(/\/:path\*$/, '');
    const matches = base === source ? path === source : path === base || (path.startsWith(`${base}/`) && !path.endsWith('/'));
    if (matches) return { status: permanent ? 308 : 307, location: destination };
  }
  return null;
}

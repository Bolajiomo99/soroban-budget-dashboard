// Helpers for the error boundary, kept apart so the component file exports only components.

const CHUNK_ERROR_RE = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i;
const URL_RE = /(?:https?|github):\/\/[^\s"'`<>)]+/gi;

export function isChunkLoadError(error: Error): boolean {
  return CHUNK_ERROR_RE.test(`${error.name} ${error.message}`);
}

export function sanitizeTechnicalDetails(text: string): string {
  return text.replace(URL_RE, '[redacted-url]');
}

// The address shown under an error: no query or fragment, which may hold a token (#108).
export function shortSource(source: string): string {
  if (!source) return '';
  const cut = source.split(/[?#]/)[0];
  return cut.length > 72 ? `${cut.slice(0, 69)}...` : cut;
}

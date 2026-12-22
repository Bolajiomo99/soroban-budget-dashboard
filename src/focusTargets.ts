// Headings that a change of view moves keyboard focus to (#56). They take focus from a script
// only (tabindex -1), so they are not tab stops and get no focus ring.
export const FUNCTIONS_HEADING_ID = 'functions-table-title';

export function historyHeadingId(name: string): string {
  return `function-history-${name}-title`;
}

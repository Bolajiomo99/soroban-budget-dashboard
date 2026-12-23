// One entry of CHANGELOG.md, as scripts/changelog.ts reads it and the page shows it.
export interface NewsEntry {
  date: string;
  kind: string;
  // Without Markdown and without the link.
  text: string;
  pr: number;
}

# Contributing to soroban-budget-dashboard

## Local setup

1. Install Node.js 24 (CI uses it; Vite 8 needs at least 20.19 or 22.12). `.nvmrc` and `package.json#engines` declare `>=24`; `npm run` commands run a small preflight and fail with a clear message on unsupported Node versions.
2. Clone the repository and install the locked dependencies:
   ```bash
   npm ci
   ```
3. Check your environment:
   ```bash
   npm run lint      # oxlint
   npm test          # Vitest with jsdom; the data API is mocked, no network
   npm run test:browser   # headless Chromium on the built site (needs npm run build first)
   npm run test:coverage  # the same tests with a coverage summary (what CI runs)
   npm run build     # tsc -b (type-checks src/, tests included), then vite build
   npm run size      # compressed size of the build against its limits
   ```
   `npm run test:coverage` enforces the coverage floor configured in `vite.config.ts`. If it fails, run the command locally and inspect the uncovered lines before lowering any threshold.
4. Run the app with `npm run dev` and open the URL Vite prints.

CI runs lint, the tests with coverage, the build, the checks of the built site (`test:headers`, `test:page`) and the size check, in that order, on every pull request to `main`, and the checks under [Docs, links and workflows](#docs-links-and-workflows). A separate Lighthouse workflow runs the built page three times and checks the middle score of performance, accessibility and best practices against `.github/lighthouse-budget.json`; the reports are uploaded as the `lighthouse-report` artifact and the scores are in its job summary. Vercel builds a preview of each pull request.

New to the code? The [contributor guide](docs/contributor-guide.md) follows one value from a snapshot field to a tested chart, explains the rules on unknown values, rendering, colours and the security policy, and shows how to make a test history with special cases.

## Test histories

`npm run generate-history` writes a history with invented numbers, for trying a change with long or untidy data:

```bash
npm run generate-history -- --help
npm run generate-history -- --snapshots 200 --functions 8 --name long
npm run generate-history -- --gaps 5 --repeated 2 --removed 1 --old-versions 5 --name untidy
npm run generate-history -- --jumps 3 --growth 1 --networks 2 --seed 7
```

With `npm run dev` running, load `http://localhost:5173/generated/long.json` in the **Data source URL** box (use the port Vite prints).

The same options and seed always give the same file. Files go to `generated/`, which git ignores and the build does not read. They are marked as generated in their data, and the page shows them under a **Generated data** note. Never use their numbers as examples of real costs.

## Rules for changes

- **Never show invented numbers as measurements.** Sample data is allowed only when the UI labels it as sample data. Real numbers come from snapshots written by [soroban-budget-core](https://github.com/BudgetGate/soroban-budget-core).
- **The snapshot format belongs to core.** Read core's `SCHEMA.md` before changing how snapshots are parsed. Don't define fields here, and treat an unknown `schema_version` as an error rather than guessing.
- **Every state has a screen:** loading, empty, error and rate-limited. A blank chart is not an error state.
- **No secrets in the bundle.** Anything in a `VITE_*` environment variable ships to the browser, so never put a token there.
- **Strict TypeScript.** Strict mode is TypeScript 6's default (the tsconfig doesn't set it, so don't turn it off). No `any` without a comment saying why.
- **Tests** mock `fetchSnapshotHistory` with typed snapshot data. Check what the page shows, not implementation details.
- **Charts** must be readable without colour alone and show units.
- **Docs** for users live in [BudgetGate/docs](https://github.com/BudgetGate/docs), not in this repo. Code guides, such as the [contributor guide](docs/contributor-guide.md) and [self-hosting guide](docs/self-hosting.md), live here.
- **Dependencies:** check that the existing stack can't do the job before adding one, and say why in the PR.

## Changelog

`CHANGELOG.md` tells visitors what changed. Add a line for every change that a visitor can notice, in the pull request that makes it:

- under today's date, in **New**, **Changed** or **Fixed**, in words for users: what they can do or see now, not how it is built;
- one line per entry, ending with the pull request: `([#123](https://github.com/BudgetGate/soroban-budget-dashboard/pull/123))`. Add it once the pull request has its number.

Tests, tools and refactoring get no entry. Dependency updates, Dependabot's included, get none either, unless they fix something visitors could notice. CI reminds you when the site changed without an entry; the reminder never fails the run, so ignore it for a change nobody can see. `npm run check:changelog` checks the format, the order of the dates and the pull request links. The newest six entries are shown on the page as **What is new**, so read yours there.

## Docs, links and workflows

```bash
npm run check:docs       # spelling and style of the Markdown files
npm run check:links      # links within the repository, anchors included; no network
npm run check:links -- --outside   # links to other sites too, as the weekly Links workflow does
npm run check:changelog  # format, dates and links of CHANGELOG.md
npm run check:workflows  # actions pinned to a commit, permissions named
actionlint               # workflow files and their shell code (version in .github/workflows/docs.yml)
```

- `check:links` also reads the addresses in the source code, such as the footer's in `src/siteLinks.ts`. A link to a file of this repository is checked against your copy, so it fails before the page it names is missing on GitHub.
- `check:docs` knows a short list of common misspellings and the names in `scripts/check-docs.ts`. It is not a dictionary. Add a rule only when every finding would be a mistake.
- `actionlint` is a program of its own ([install it](https://github.com/rhysd/actionlint/blob/main/docs/install.md)); it checks shell code only when [ShellCheck](https://www.shellcheck.net/) is installed too. CI has both.
- Pin a new action to a full commit with its version in a comment, give the workflow only the permissions it needs, and set `persist-credentials: false` on `actions/checkout`.

## Download size

CI compresses every file of the build and adds the sizes, with the change from the base branch, to the summary of the `Dashboard CI` run. It fails when the scripts, the styles, the fonts, the previews (the shared-link picture and the home screen icons, which a visit does not load) or the other files together pass their limit in `.github/bundle-budget.json`, in bytes after gzip.

If it fails:

1. Run `npm run build` and `npm run size`. "Largest parts" lists the code each package adds, before it is minified and compressed.
2. Compare that list with the one on `main`. The usual cause is a new dependency, or an import that pulls in a whole library.
3. Use a smaller import, do without the package, or load the code later with `import()`.
4. If the growth is worth it, raise the limit in the same PR and say why.

## Hosts, storage, fonts and shared links

- **A new host** or a new key in `localStorage` fails `src/requests.test.ts` or `src/browserStorage.test.ts` until it is in `src/requests.ts` or `src/browserStorage.ts`. Update the texts in `src/i18n/privacy.ts`, `PRIVACY_DATE` and the list in `docs/self-hosting.md` with it. `npm run test:browser` also records the hosts the built page really contacts.
- **Styles** cannot be written into the HTML: the policy is `style-src 'self'`. React's `style` property and Recharts still work, because they set styles from code.
- **Fonts** are cut to the characters the page uses. For a new character, add it to `scripts/subset-fonts.py` and to `unicode-range` in `src/index.css`, and run the script.
- **The shared-link picture and icons** come from `npm run link-preview`; `npm run test:page` checks the built page's tags and pictures.

## Accessibility checks

`tests/browser/run.mjs` (`npm run test:browser`, after `npm run build`) opens the built site in headless Chromium: sample data, a loaded history answered by the browser test itself (no outside host), an error, choosing a function and typing quickly into the address field. Any console error fails it. On failure, a picture, a trace and the messages stay in `browser-test-results/`; CI uploads them. It needs Chromium for `playwright-core`: `npx playwright-core install chromium`.

`src/accessibility.test.tsx` runs [axe-core](https://github.com/dequelabs/axe-core) on six screens: sample data, a loaded source, one function's history, an error, a rate limit and an empty history. The charts are drawn at a fixed size, so their SVG is checked too. It runs with `npm test`, so CI fails on any new problem.

- **Known problems** are listed in `src/accessibilityKnown.ts`, each with the issue that fixes it. A listed problem that no longer occurs also fails the test, so remove its entry in the PR that fixes it. Do not add an entry without an issue.
- **Undecided rules:** axe cannot decide some rules without a person or real rendering. They are listed in the same file with what covers them instead, and the test fails if axe leaves another rule undecided.
  - Contrast (`color-contrast`) needs a person. jsdom does not render, and even in a real browser axe cannot judge most text here, because the scan-line overlay and translucent panels sit behind it. Check it with a colour picker or your browser's contrast tool; low-contrast text is #57.
  - `label-content-name-mismatch` needs review: a control whose `aria-label` replaces its text must contain the visible words.

What an automated check cannot find, so look for it yourself in a browser:

- whether the order of the keyboard focus makes sense, and whether focus is visible (#56);
- whether changes are announced at the right moment, such as loading and errors (#55);
- whether a chart's text summary says what matters about it (#58);
- whether series can be told apart without colour, at 200% zoom and on a narrow screen (#59, #60);
- motion for people who ask for less (#61).

## Malware scan

Every PR is scanned with ClamAV, dependencies included. `python3 .github/scripts/check_files.py` also rejects what a virus scanner can miss:

- hidden characters that make code read differently from what runs;
- programs, archives and other binary files. An image or font that belongs here must be listed in `.github/allowed-binaries.txt`;
- symbolic links, submodules, and editor or agent settings that can run commands when the folder is opened (`.vscode/`, `.cursor/`, `.claude/`, `.mcp.json`);
- an npm package that does not come from the npm registry under its own name, or any setting in `.npmrc` other than `ignore-scripts=true`. That setting stops dependencies from running code on your computer while they are installed; `npm test` and `npm run` still work.

A passing scan is not proof that a change is safe, so reviewers still read every line, above all changes to `.github/`, scripts and lockfiles.

## Submitting a PR

- Base your branch on `main`.
- Link the issue it resolves (`Closes #<n>`), and keep the change to that issue.
- Say in the PR what you ran and what you saw. For UI changes, say that you looked at the page in a browser (`npm run dev` or the Vercel preview) and what it showed.
- If a visitor can notice the change, add an entry to [`CHANGELOG.md`](CHANGELOG.md).
- If you change what the app shows or how it loads data, open a matching PR in [BudgetGate/docs](https://github.com/BudgetGate/docs) and link the two.

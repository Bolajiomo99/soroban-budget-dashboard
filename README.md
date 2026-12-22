<p align="center"><img src=".github/avatar.png" width="120" alt="Budget Gate logo: a resource-cost gauge behind a gate bar"></p>

# soroban-budget-dashboard

<p align="center">
  <a href="https://github.com/BudgetGate/soroban-budget-dashboard/actions/workflows/ci.yml"><img src="https://github.com/BudgetGate/soroban-budget-dashboard/actions/workflows/ci.yml/badge.svg" alt="Dashboard CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/BudgetGate/soroban-budget-dashboard" alt="License: MIT"></a>
</p>

<p align="center"><a href="https://budgetgate.github.io/docs/">Docs</a> · <a href="https://budgetgate.github.io/docs/#see-it-run">Demo (75 s)</a> · <a href="https://budgetgate-dashboard.vercel.app/">Dashboard</a> · <a href="https://github.com/BudgetGate/soroban-budget-core/discussions">Discussions</a></p>

<p align="center">
  <img src=".github/screenshots/overview.png" width="480" alt="Status cards for a real history: latest commit 7de6fca, regression state Clear, 6 functions tracked; below them, Trend alerts says no function is trending toward a cap or creeping up, followed by the rules.">
</p>

**See at which commit each function of your Soroban contract got more expensive: a web page that charts the history of [Budget Gate](https://github.com/BudgetGate/soroban-budget-core) snapshots, entirely in your browser, with no backend.**

> Budget Gate is early-stage: it is not audited and not production-ready.

## See your own project in three steps

1. In the [Budget Gate GitHub Action](https://github.com/BudgetGate/soroban-budget-action) (`v0.2.0` or later), set `history-branch: budgetgate-history` and give the job `contents: write`.
2. Push to your default branch. Each push appends that commit's snapshot to `history.json` on the `budgetgate-history` branch.
3. Open [budgetgate-dashboard.vercel.app](https://budgetgate-dashboard.vercel.app/) and enter `https://raw.githubusercontent.com/<owner>/<repo>/budgetgate-history/history.json` in the **Data source URL** box.

Until you enter a URL, the page shows built-in examples under a **Sample data** note. They are not measurements.

## Make a history without GitHub Actions

The dashboard reads any public JSON history. You can build one with [soroban-budget-core](https://github.com/BudgetGate/soroban-budget-core) and a short script from GitLab CI or a plain web server. The file is an object with a `snapshots` array, oldest first, and each entry is a snapshot from core.

### Build the file with a script

`budget-core history append` is on core's `main` and comes with the first release after `v0.2.8`; until then, build core from `main` (`go build -o budget-core .` in a clone). This script measures the fixture, then adds the snapshot to the history and keeps the last 200 snapshots:

```sh
#!/bin/sh
# Run after each merge to your main branch.
set -eu
budget-core --fixture budget/fixture.json \
  --rpc-url "$SOROBAN_RPC_URL" \
  --commit-sha "${CI_COMMIT_SHA:-$(git rev-parse HEAD)}" \
  --output-json new.json
budget-core history append --history public/history.json new.json --limit 200
```

`budget-core history append` creates `history.json` on the first run, refuses to overwrite an invalid file, and writes it atomically. [Core's offline commands](https://github.com/BudgetGate/soroban-budget-core#offline-commands-validate-merge-history-show-migrate-inspect) also include `history report` for checking the file. Keep `SOROBAN_RPC_URL` in CI secrets when it has a key, not in the script or the history file.

### GitLab CI and GitLab Pages

Add a job like this to `.gitlab-ci.yml`. It runs on the default branch and publishes `public/history.json` with GitLab Pages:

```yaml
pages:
  image: golang:1.26
  rules:
    - if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
  script:
    - export PATH="$(go env GOPATH)/bin:$PATH"
    # go install names the binary soroban-budget-core. Pin a release after v0.2.8 once there is one.
    - go install github.com/budgetgate/soroban-budget-core@main
    - soroban-budget-core --fixture budget/fixture.json --rpc-url "$SOROBAN_RPC_URL" --commit-sha "$CI_COMMIT_SHA" --output-json new.json
    - soroban-budget-core history append --history public/history.json new.json --limit 200
  artifacts:
    paths:
      - public
```

The dashboard URL is `https://<namespace>.gitlab.io/<project>/history.json`. The dashboard fetches it from another origin, so the response must carry the `Access-Control-Allow-Origin` header shown below. GitLab Pages adds it for public pages; check your project's response with `curl -I` and add the header in front if it is missing.

### Plain web server (nginx)

Serve only the history file, with the header browsers need for a cross-origin read:

```nginx
location = /history.json {
    root /var/www/budgetgate;
    default_type application/json;
    add_header Access-Control-Allow-Origin * always;
    add_header Cache-Control "public, max-age=60";
}
```

`Access-Control-Allow-Origin: *` is required because the dashboard is on another origin. Without it, the browser blocks the read and the page shows a failed fetch. Do not require cookies or authentication: the dashboard sends none.

### How many snapshots

Keep the last 200 snapshots, as the script does with `--limit 200`. This matches the GitHub Action, and it is the size the dashboard's charts and tables are checked at (200 snapshots of 30 functions, about 1.1 MB). More snapshots make the file larger and the charts denser without showing older history clearly. Core's `history append` drops the oldest snapshots when the limit is reached.

### What becomes public

The history is served to anyone with its URL, and the dashboard has no token. Each snapshot contains commit SHAs, measurement times, network, function names and fixture IDs, resource measurements and shares of network caps. Treat the file as public:

- Do not put secrets, private keys, private source or untrusted input in the fixture, its arguments or `--rpc-url`. Keep RPC URLs with keys in CI secrets.
- Anyone who can read the URL can see which commits and functions you measure.
- Serve only `history.json` (and `public/` when you use Pages), not your whole repository or CI workspace.

### Several histories in one project

When a project publishes more than one contract history, put an `index.json` next to the history files and enter *that* URL as the data source. The file is either a list of entries or a version 1 object with an `entries` list:

```json
{
  "version": 1,
  "entries": [
    { "name": "Token", "path": "token/history.json" },
    { "name": "AMM", "path": "amm/history.json" }
  ]
}
```

The equivalent `[{ "name": "Token", "path": "token/history.json" }, ...]` is also accepted. `name` is a non-empty label shown on the overview; `path` is a **relative** path to a single history file (the same formats as any other data source: a history, a single snapshot, or a list of snapshots). Each path is resolved inside the directory of `index.json`; an absolute address, another host, another scheme (`javascript:`, `data:`, `github://`, …), a protocol-relative address (`//host/…`), a backslash, a query or fragment, or a `..` that escapes that directory is refused. A contract that is missing, unreadable or invalid is shown as unavailable on the overview; it does not stop the other contracts from loading. Choose a contract to see its full charts and tables, then use **All histories** to return to the overview.

The same rules apply to a `github://owner/repo/ref/dir/index.json` source: paths stay inside `dir/` in that repository and ref. Only public histories work; the dashboard still sends no token. The URL must end in `index.json` for the source to be read as an index; nothing else about the data source changes.

<p align="center">
  <img src=".github/screenshots/function-history.png" alt="The history table for deposit_alice, newest first: the same values at every commit from 79c99ec on, with ±0% changes, and &quot;not in this snapshot&quot; for the older commits.">
</p>
<p align="center"><sub>Pictures of a real public history: <a href="https://github.com/BudgetGate/budgetgate-action-test">budgetgate-action-test</a>'s, at commit db46827. More in <a href=".github/screenshots/README.md"><code>.github/screenshots/</code></a>; made with <code>npm run screenshots</code>.</sub></p>

## What it shows

Each feature in a paragraph; the exact rules are in the [dashboard docs](https://budgetgate.github.io/docs/dashboard/) and the [documentation page](https://budgetgate.github.io/docs/dashboard/documentation).

**Data sources.** A `https://` URL that returns JSON, or `github://owner/repo/branch/path/to/history.json` for a file in a public repository, read through the GitHub API without a token. `owner/repo` stands for its `history.json` on the `budgetgate-history` branch, and [`/?source=owner/repo`](https://budgetgate-dashboard.vercel.app/?source=BudgetGate/budgetgate-action-test) opens the page with it. Only this short form is read from the page's address, so that no link carries a token. The file can be a history (an object with a `snapshots` array), a single snapshot, or a JSON array of snapshots, which is ordered by `generated_at`. Snapshots follow core's [`SCHEMA.md`](https://github.com/BudgetGate/soroban-budget-core/blob/main/SCHEMA.md) with `schema_version` `1.0` or `2.0`. A source ending in `index.json` lists several histories instead, as described in [Several histories in one project](#several-histories-in-one-project). To look at a snapshot written locally by core, serve it over `http://localhost` or [run the container](#self-hosting-with-a-container).

**Recent sources.** The last 5 sources that loaded are kept in this browser's `localStorage` and offered when the URL box has focus. Addresses with a user name, password or token-like query are never stored. Sources can be removed one by one or all at once.

**Status cards.** The latest commit, the number of tracked functions, and a regression state that checks all five metrics between the last two snapshots for a rise of more than the regression limit (10% by default, core's default rule), or any rise from 0, and says how many functions and which metrics rose. With one snapshot it says it needs two.

**Networks.** When a history holds snapshots from more than one network, a selector picks one (the newest snapshot's network at first), says how many snapshots it hides, and every card, alert, chart and table follows it. A snapshot whose network is unknown is not a network of its own: it is shown when the history has one network and hidden when it has more. As in core, a network is unknown when the snapshot has no `network` or no `generated_at`; the second covers snapshots from before core recorded real metadata, whose `network` is a hardcoded `testnet`. Core's raw local passphrase counts as `local`. The embed shows the newest network the same way.

**Trend alerts.** Slow growth that the single-commit card misses, for functions in the latest snapshot: a function projected to reach the cap alert level (80% by default) within 10 commits, and a metric that rose in each of the last 3 measurements by the creep limit (10% or more by default) in total. Each alert shows its numbers and opens the function's history. The panel and the charts link to the guide to [reading the charts](https://budgetgate.github.io/docs/dashboard/reading-charts).

**Alert limits.** A small panel lets the reader set the regression limit, the cap alert level and the creep limit. Values stay in this browser and the defaults can be restored. Invalid values are refused with a message. When a value differs from its default, the page says so, and every text that states a limit uses the current value.

**Cost jumps.** Every past rise above the regression limit, not only the last two snapshots: commit, date, function, metric, old and new value, with a switch to sort by size. Choosing an entry opens that function's history at the jump's commit. A jump later returned to its old value or below is marked as undone. Long histories show the first 20 with a button to show all.

**Download.** Above the charts, **Whole history** saves the loaded history as a `history.json` this page can load again, and **Only what is shown** saves the chosen functions and range. A part, and sample data, say so in the file's `dashboard_note`. The file name has the project and the day of the download.

**Largest falls.** A fall of more than 10% since the previous snapshot is named on the regression card, below and smaller than a regression. The falls of the whole history are listed with commit, function, metric and size; one that only undoes an earlier rise is called a return to normal, and one that was undone later says so. A metric that fell in each of the last 3 measurements by 10% or more in total is shown after the trend alerts, apart from the warnings. A fall can also mean that a function does less than before, and the page says so. A removed function is never a fall.

**Top movers and function changes.** The largest rises and falls of a metric over the last commit, the last 10 or the whole history; and each commit that added or removed functions, with a possible rename when the two share a fixture.

**Charts.** CPU instructions, ledger bytes (read and write) and footprint entries (all and read-write), per commit, for all functions summed, one function, or up to 5 compared. Each axis carries its unit, and lines differ by dash pattern, not only by color. A strip above the charts selects a range of commits, a switch shows percent change instead of absolute values, and **By function** stacks each function's part of the total.

**Tables.** The latest measurement of every function, with its change and share of the network cap, optionally grouped by contract name; and, for one function, a row per snapshot so a jump can be traced to its commit.

**Cost stability.** Each function's table row also says how stable its CPU instructions are: how often the value changed over the last 21 changes from the same network as the latest measurement, the usual (median) and largest percent change, and how the latest change compares with the 20 before it (for example, "larger than any of the last 20 changes"). A change from 0 counts as a change but has no percentage. It does not say whether the code or the network caused a change. Fewer than 3 measurements is too few to say.

**Unknown is never 0.** A missing or `null` value is drawn as a gap and written as "not reported" or "not in this snapshot"; a sum over all functions is never taken over a partial set. Memory is not charted, because core records it as `null`.

**Errors.** An unknown `schema_version` or a malformed file is an error naming the snapshot. A GitHub rate limit is shown as **Too many requests** with the time to try again, when GitHub gives one. A single snapshot gets a guide that explains its numbers and how to start a history.

**Version and problems.** The footer names the commit the page was built from. **Report a problem** there opens the bug form with the version, the browser and the kind of data source filled in, and shows them first; the address of the source is never included. When a newer version is deployed while the page is open, the page offers to load it. What changed is in the [changelog](CHANGELOG.md), and the newest entries are at the top of the page until you mark them as read.

## Embed one chart

`/embed.html` is a small, read-only page that shows one chart for the `source` and `function` in its address. Copy this into any page or wiki:

```html
<iframe
  src="https://budgetgate-dashboard.vercel.app/embed.html?source=https%3A%2F%2Fraw.githubusercontent.com%2Fowner%2Frepo%2Fbudgetgate-history%2Fhistory.json&function=mint"
  title="Budget Gate cost chart for mint"
  width="720" height="420" loading="lazy"
  style="border: 1px solid #ccc; max-width: 100%"
></iframe>
```

- `source` is the same history URL or `github://owner/repo/branch/path` the dashboard takes. URL-encode it.
- `function` is the function name to chart.
- `metric` is optional: `cpu_instructions` (default), `read_bytes`, `write_bytes`, `read_entries` or `write_entries`.

The page has no controls and links to the full dashboard. Errors and missing data are shown in the same small space.

Only `embed.html` may be framed. The main page keeps `frame-ancestors 'none'` and `X-Frame-Options: DENY`; `embed.html` gets `frame-ancestors *` and no `X-Frame-Options` (that header cannot list allowed origins). Both pages share the rest of the security headers. `vercel.json` and the container's nginx files set these rules, and tests compare them.

## Privacy

The site has no server of its own, no accounts, no cookies and no analytics. It requests its own files, the address you enter, and `api.github.com` for GitHub repositories; nothing else. Settings, notes and recent addresses stay in your browser. The [**Privacy** panel](https://budgetgate-dashboard.vercel.app/#privacy) at the bottom of the page says what each host can see, lists what is stored and has a button that deletes it. The same list is in the [self-hosting guide](docs/self-hosting.md#what-the-site-requests).

## Limitations

- **Public repositories only.** The dashboard has no token, so it cannot read private repositories, and `github://` sources share GitHub's limit of 60 unauthenticated requests per hour per IP address.
- **Needs a history file.** Charts over time need a history written by the Action's `history-branch` input (since `v0.2.0`), or by core and a script as shown above. Both keep the last 200 snapshots.
- **Caching.** A `github://` history is reused for as long as GitHub says it is fresh (60 s on the Contents API); the page says when it was fetched. An `https://` source is left to the browser's cache: raw.githubusercontent.com may show the same copy for up to 5 minutes. The refresh button reloads even when the URL is unchanged. The page stays visible meanwhile; if the refresh fails, the old data stays with the reason and the time it was loaded.
- **Thresholds.** The regression limit (10%), cap alert level (80%) and creep limit (10%) default to core's flag defaults. You can change them in this browser under **Alert limits**; the dashboard does not read your own core flags, and the cap window (5 measurements) and horizon (10 commits) stay fixed.
- **Cap alerts** need 5 measurements with a cap figure (snapshots made before core read network caps have none), and cannot say which metric is closing in on its cap.

## Development

How the app loads, checks and charts the history, and why: [ARCHITECTURE.md](ARCHITECTURE.md). Tests use real snapshots copied from core's `testdata/` with their origin stated in [`src/testdata/README.md`](src/testdata/README.md).

Requires Node.js 24 (what CI uses).

```bash
git clone https://github.com/BudgetGate/soroban-budget-dashboard.git
cd soroban-budget-dashboard
npm ci
npm run dev       # Vite dev server, http://localhost:5173 by default
npm run lint      # oxlint
npm test          # Vitest
npm run test:coverage  # Vitest with a coverage summary (CI runs this)
npm run build     # type-check, then build into dist/
npm run preview   # serve dist/ with the headers, redirects and 404 page of the live site
npm run test:headers  # check the built site and its headers (after npm run build)
npm run test:page  # check the built page's preview tags, pictures and icons (after npm run build)
npm run link-preview  # make the shared-link picture and the icons again
npm run screenshots  # rebuild and retake .github/screenshots/ (needs: npx playwright-core install chromium)
npm run generate-history  # invented test data into generated/ (see CONTRIBUTING.md)
```

### Check a history file

[`public/history.schema.json`](public/history.schema.json) describes the history wrapper the dashboard loads (`{"snapshots": [...]}`) and is served at <https://budgetgate-dashboard.vercel.app/history.schema.json>. Snapshot fields follow core's [`SCHEMA.md`](https://github.com/BudgetGate/soroban-budget-core/blob/main/SCHEMA.md). To check a file on the command line:

```bash
curl -sO https://budgetgate-dashboard.vercel.app/history.schema.json
npx --yes ajv-cli@5 validate --spec=draft2020 -s history.schema.json -d history.json
```

The app also loads a single snapshot or a JSON array of snapshots; the schema describes the `{"snapshots": [...]}` wrapper.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules for changes and pull requests, and the [contributor guide](docs/contributor-guide.md) for a walkthrough from a snapshot field to a tested chart.

## Deployment

Vercel builds every pull request as a preview and deploys `main` to the live URL. `npm run build` writes a static site to `dist/`. `vercel.json` sets the response headers: a Content Security Policy (scripts, styles and fonts from the site only; data from any `https:` URL, since you choose the data source), no framing except `/embed.html`, `nosniff` and no referrer. It also sends `/docs` to the documentation site. Any other unknown address gets `404.html` with status 404. The footer's version comes from Vercel's commit variable or from Git; a build from an archive says that the version is unknown.

## Self-hosting with a container

The `Dockerfile` builds the site and serves it with nginx as an unprivileged user (uid 101) on port 8080, with the same response headers as `vercel.json`. No image is published; build it yourself:

```bash
docker build -t budgetgate-dashboard --build-arg BUDGETGATE_COMMIT="$(git rev-parse HEAD)" .
docker run --rm -p 8080:8080 \
  -v "$PWD/histories:/usr/share/nginx/html/histories:ro" \
  budgetgate-dashboard
```

The build argument is the version in the footer; without it, the page says that its version is unknown.

Open http://localhost:8080 and enter `/histories/history.json` (any file in the mounted folder) as the data source; `/histories/` lists the files. The mount is optional: `https://` and `github://` sources work as on the live site. History files are revalidated on every load, so a changed file shows on refresh. CI builds the image and checks the page, a mounted history and the headers (`docker/smoke-test.mjs`).

To host your own copy with nginx or a static host (Netlify or Cloudflare Pages), serve private histories from the same site, change the allowed data hosts or update your copy, see [docs/self-hosting.md](docs/self-hosting.md).

## Community

Questions and ideas: [GitHub Discussions](https://github.com/BudgetGate/soroban-budget-core/discussions). Contributions are welcome; see [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [open issues](https://github.com/BudgetGate/soroban-budget-dashboard/issues).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The font, JetBrains Mono, is under the [SIL Open Font License 1.1](public/licenses/JetBrainsMono-OFL.txt).

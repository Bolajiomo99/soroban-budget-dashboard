# Changelog

What changed for visitors of the [dashboard](https://budgetgate-dashboard.vercel.app/), newest first. The dashboard has no releases: every merge is deployed, so entries are listed by date and link to their pull request. Work that visitors cannot notice, such as tests, tools and dependency updates, is left out. The groups follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), in plainer words: New, Changed and Fixed.

## 2026-12-22

### New

- A footer with the version of the page, linked to its commit, and links to the documentation, the code, the issue forms, the discussions and the licence. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))
- **Report a problem** in the footer opens the bug form with the version, the browser and the kind of data source filled in, after showing what will be filled in. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))
- A notice when a newer version of the page was deployed while it was open. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))
- A page for wrong addresses, with links to the dashboard and its documentation. An address such as `/owner/repo` can be opened as a data source. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))
- `/?source=owner/repo` opens the dashboard with that repository's history. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))
- This changelog, and **What is new** at the top of the page until you mark it as read. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))

### Changed

- Addresses under `/docs`, where the documentation used to be, lead to the documentation site. ([#270](https://github.com/BudgetGate/soroban-budget-dashboard/pull/270))

## 2026-12-21

### New

- A light theme. It follows your system, or your own choice in the header. ([#240](https://github.com/BudgetGate/soroban-budget-dashboard/pull/240))
- Tables can be sorted by any column, and the functions table can be searched and filtered. ([#245](https://github.com/BudgetGate/soroban-budget-dashboard/pull/245))
- The dashboard in Spanish, with a language switch in the header. ([#256](https://github.com/BudgetGate/soroban-budget-dashboard/pull/256))
- **Closest to network limits** lists the functions by their share of a network limit. ([#256](https://github.com/BudgetGate/soroban-budget-dashboard/pull/256))
- Compare a snapshot file from your computer with the loaded history. The file is not uploaded. ([#262](https://github.com/BudgetGate/soroban-budget-dashboard/pull/262))
- Projects with several contracts: an `index.json` lists their histories, with an overview of all of them. ([#260](https://github.com/BudgetGate/soroban-budget-dashboard/pull/260))
- The tooltip of a chart shows the change since the previous measurement. ([#232](https://github.com/BudgetGate/soroban-budget-dashboard/pull/232))
- Enter `owner/repo` or the address of a GitHub repository as the data source. ([#259](https://github.com/BudgetGate/soroban-budget-dashboard/pull/259))
- Release tags from GitHub can be shown on the charts. ([#259](https://github.com/BudgetGate/soroban-budget-dashboard/pull/259))

### Changed

- Low-contrast text is easier to read, and the lines of a chart also differ by the shape of their points. ([#247](https://github.com/BudgetGate/soroban-budget-dashboard/pull/247))
- A history larger than 10 MiB is refused with a message, and a slow download shows its progress. ([#259](https://github.com/BudgetGate/soroban-budget-dashboard/pull/259))

### Fixed

- A snapshot that does not say which network it was measured on is no longer compared with those that do. ([#233](https://github.com/BudgetGate/soroban-budget-dashboard/pull/233))

## 2026-12-20

### New

- **Alert limits**: choose your own limits for regressions, cap alerts and slow growth. ([#254](https://github.com/BudgetGate/soroban-budget-dashboard/pull/254))
- **Cost jumps** lists every past rise above the regression limit. ([#254](https://github.com/BudgetGate/soroban-budget-dashboard/pull/254))
- **Cost stability** in the functions table says how often a function's cost changes, and by how much. ([#253](https://github.com/BudgetGate/soroban-budget-dashboard/pull/253))
- `/embed.html` shows one chart that other sites can embed. ([#253](https://github.com/BudgetGate/soroban-budget-dashboard/pull/253))
- Download the charted data as CSV, or a chart as a PNG picture. ([#252](https://github.com/BudgetGate/soroban-budget-dashboard/pull/252))
- Commits in the tables link to GitHub. ([#252](https://github.com/BudgetGate/soroban-budget-dashboard/pull/252))
- Choose whether changes are shown in percent, as numbers or as both, and what they are compared with. ([#243](https://github.com/BudgetGate/soroban-budget-dashboard/pull/243))
- Every metric has a short explanation next to its name. ([#244](https://github.com/BudgetGate/soroban-budget-dashboard/pull/244))
- Write your own notes on commits. They stay in your browser. ([#242](https://github.com/BudgetGate/soroban-budget-dashboard/pull/242))
- Hide a line of a chart by choosing it in the legend. ([#241](https://github.com/BudgetGate/soroban-budget-dashboard/pull/241))
- Charts can place snapshots by date instead of one step per commit. ([#238](https://github.com/BudgetGate/soroban-budget-dashboard/pull/238))
- The title and icon of the browser tab show the data source and whether there is a regression. ([#237](https://github.com/BudgetGate/soroban-budget-dashboard/pull/237))
- Keyboard shortcuts; press `?` to see them. ([#236](https://github.com/BudgetGate/soroban-budget-dashboard/pull/236))
- The page can be printed. ([#235](https://github.com/BudgetGate/soroban-budget-dashboard/pull/235))
- Points that rose above the regression limit are marked on the charts. ([#231](https://github.com/BudgetGate/soroban-budget-dashboard/pull/231))
- A heat map of functions and commits. ([#230](https://github.com/BudgetGate/soroban-budget-dashboard/pull/230))
- A small trend line for each function in the functions table. ([#229](https://github.com/BudgetGate/soroban-budget-dashboard/pull/229))
- Memory use is shown when the history has usable values. ([#228](https://github.com/BudgetGate/soroban-budget-dashboard/pull/228))
- Download the loaded history, or only the part that is shown. ([#227](https://github.com/BudgetGate/soroban-budget-dashboard/pull/227))
- **Data details**: what was loaded, and anything odd in it. ([#226](https://github.com/BudgetGate/soroban-budget-dashboard/pull/226))
- A container image for hosting your own copy. ([#225](https://github.com/BudgetGate/soroban-budget-dashboard/pull/225))
- Compare two projects side by side. ([#224](https://github.com/BudgetGate/soroban-budget-dashboard/pull/224))
- Switches for short or exact numbers, and for bytes or KiB. ([#223](https://github.com/BudgetGate/soroban-budget-dashboard/pull/223))
- Switches for your own time zone or UTC, and for how times are written. ([#222](https://github.com/BudgetGate/soroban-budget-dashboard/pull/222))
- Open a chart in full screen. ([#221](https://github.com/BudgetGate/soroban-budget-dashboard/pull/221))
- **Release summary** writes a short text about cost changes for your release notes. ([#220](https://github.com/BudgetGate/soroban-budget-dashboard/pull/220))
- Copy a table as Markdown, CSV or text. ([#219](https://github.com/BudgetGate/soroban-budget-dashboard/pull/219))
- A cap alert shows a small chart of the projection behind it. ([#218](https://github.com/BudgetGate/soroban-budget-dashboard/pull/218))
- Mute an alert that has been dealt with. ([#217](https://github.com/BudgetGate/soroban-budget-dashboard/pull/217))
- Choose the network when a history has snapshots from more than one. ([#212](https://github.com/BudgetGate/soroban-budget-dashboard/pull/212))
- Choose a commit on one chart to highlight it on all of them and see its details. ([#206](https://github.com/BudgetGate/soroban-budget-dashboard/pull/206))
- Choose the vertical axis of each chart: from zero, fitted to the data, or logarithmic. ([#204](https://github.com/BudgetGate/soroban-budget-dashboard/pull/204))
- A JSON Schema for checking a history file, at `/history.schema.json`. ([#257](https://github.com/BudgetGate/soroban-budget-dashboard/pull/257))

### Changed

- On small screens the tables are shown as cards. ([#258](https://github.com/BudgetGate/soroban-budget-dashboard/pull/258))
- Plain words instead of terminal slang. ([#239](https://github.com/BudgetGate/soroban-budget-dashboard/pull/239))
- The page keeps the loaded data while it refreshes, also when the refresh fails. ([#227](https://github.com/BudgetGate/soroban-budget-dashboard/pull/227))
- The regression card checks all five metrics, not only CPU instructions. ([#212](https://github.com/BudgetGate/soroban-budget-dashboard/pull/212))

### Fixed

- Snapshots that are out of order or repeated are handled. ([#258](https://github.com/BudgetGate/soroban-budget-dashboard/pull/258))

## 2026-12-18

### New

- **Top movers** and **Function changes**: the largest rises and falls, and which commits added or removed functions. ([#213](https://github.com/BudgetGate/soroban-budget-dashboard/pull/213))
- The last five data sources that loaded are offered in the address field. They stay in your browser. ([#209](https://github.com/BudgetGate/soroban-budget-dashboard/pull/209))
- Open a single snapshot or a list of snapshots, not only a history. ([#208](https://github.com/BudgetGate/soroban-budget-dashboard/pull/208))
- Zoom into a part of the history, and show changes in percent from its first snapshot. ([#205](https://github.com/BudgetGate/soroban-budget-dashboard/pull/205))
- Search for a function by name, and group functions by contract. ([#202](https://github.com/BudgetGate/soroban-budget-dashboard/pull/202))

### Changed

- A damaged history gets a message that names the snapshot, the function and the field, and one broken section no longer takes down the whole page. ([#210](https://github.com/BudgetGate/soroban-budget-dashboard/pull/210))

## 2026-12-17

### New

- Compare up to five functions, or show each function's part of the total. ([#207](https://github.com/BudgetGate/soroban-budget-dashboard/pull/207))

## 2026-11-09

### Changed

- The site sends security headers, so other sites cannot frame it and it runs only its own scripts. ([#83](https://github.com/BudgetGate/soroban-budget-dashboard/pull/83))

## 2026-11-06

### Changed

- The Budget Gate logo is the icon of the page. ([#80](https://github.com/BudgetGate/soroban-budget-dashboard/pull/80))

### Fixed

- When a history cannot be read, the message gives the HTTP status or says that the address did not return JSON. ([#77](https://github.com/BudgetGate/soroban-budget-dashboard/pull/77))

## 2026-10-29

### Changed

- The refresh button loads the data again even when the address is unchanged, and the page says when a GitHub history was fetched. ([#29](https://github.com/BudgetGate/soroban-budget-dashboard/pull/29))

### Fixed

- A function name that is repeated in a snapshot counts as not measured there, instead of using one of its values. ([#47](https://github.com/BudgetGate/soroban-budget-dashboard/pull/47))

## 2026-10-28

### New

- **Trend alerts** for functions that are heading for a network limit or growing slowly. ([#26](https://github.com/BudgetGate/soroban-budget-dashboard/pull/26))
- Tables with the latest cost of every function, and the history of one. ([#23](https://github.com/BudgetGate/soroban-budget-dashboard/pull/23))

### Fixed

- GitHub histories larger than 1 MB load. ([#28](https://github.com/BudgetGate/soroban-budget-dashboard/pull/28))
- Typing an address no longer crashes the page. ([#20](https://github.com/BudgetGate/soroban-budget-dashboard/pull/20))

## 2026-10-27

### New

- Charts for ledger bytes and footprint entries. ([#12](https://github.com/BudgetGate/soroban-budget-dashboard/pull/12))
- A screen for GitHub's rate limit that says when to try again. ([#13](https://github.com/BudgetGate/soroban-budget-dashboard/pull/13))

### Changed

- The built-in numbers are labelled as sample data, and the demo and the badge that suggested live data are gone. ([#15](https://github.com/BudgetGate/soroban-budget-dashboard/pull/15))
- A snapshot with an unknown schema version is refused. ([#13](https://github.com/BudgetGate/soroban-budget-dashboard/pull/13))
- A value that was not measured is a gap in the chart, not 0. Memory is no longer charted. ([#12](https://github.com/BudgetGate/soroban-budget-dashboard/pull/12))
- The documentation moved to its own site. ([#7](https://github.com/BudgetGate/soroban-budget-dashboard/pull/7))

### Fixed

- The heading fits on small screens. ([#16](https://github.com/BudgetGate/soroban-budget-dashboard/pull/16))

## 2026-09-16

### New

- Charts of the cost of each function from commit to commit. ([#3](https://github.com/BudgetGate/soroban-budget-dashboard/pull/3))

## 2026-09-15

### New

- Load a history from a public GitHub repository. ([#1](https://github.com/BudgetGate/soroban-budget-dashboard/pull/1))

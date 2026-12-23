<!-- Keep the change to one issue, and base the branch on main.
     Delete a section only if you say why it does not apply. "Not checked"
     is a useful answer; a tick for something you did not do is not. -->

Closes #

## What changed, and why

<!-- What the page did before, what it does now, and why this way rather
     than another. Name anything you deliberately left alone. -->

## What was run

<!-- Say what you ran and what you saw, not only that you ran it. Paste the
     counts, and any failure you believe is unrelated, with its output.
     CI runs lint, the tests with coverage, the build and the size check,
     in that order. -->

- [ ] `npm run lint` —
- [ ] `npm test`, or `npm run test:coverage` —
- [ ] `npm run build` —
- [ ] `npm run size`, if the build grew or a dependency changed —
- [ ] `python3 .github/scripts/check_files.py`, if files were added —

New or changed tests, and what they check about what the page shows:

## Looked at in a browser

<!-- For a UI change, open the page (`npm run dev`, a local production
     build, or the Vercel preview) and say which. If this changes nothing
     a person can see, write that here instead of leaving it blank. -->

What I loaded (sample data, a real history, a single snapshot, an error,
an empty or rate-limited source), and what it showed:

### Pictures at several widths

<!-- For a UI change, a picture at each width, of the same state. 320 px is
     where headings and tables break first. Cover any private address, and
     never show a token. -->

| 320 px | 768 px | 1280 px |
| --- | --- | --- |
|  |  |  |

Sideways scrolling, clipped text or overlapping controls at any width:

## Keyboard and reading check

- [ ] Every new or changed control can be reached and used with the keyboard alone, in an order that makes sense.
- [ ] Focus is visible throughout, and is not lost when something opens, closes or reloads.
- [ ] Charts and states can be read without colour alone, and show their units.
- [ ] Loading, empty, error and rate-limited states each have a screen. A blank chart is not an error state.

Assistive technology used, if any, and what it announced:

## Documentation

<!-- User docs live in BudgetGate/docs, not in this repo. If this changes
     what the app shows or how it loads data, open a matching PR there and
     link the two. -->

- BudgetGate/docs PR:
- Or, why no documentation change is needed:

CHANGELOG.md entry, or why visitors cannot notice this:

README.md, ARCHITECTURE.md or CONTRIBUTING.md changed here, if any:

## Rules for changes

<!-- From CONTRIBUTING.md. Tick what applies and delete the rest, or say
     why a line does not apply. -->

- [ ] No invented numbers are shown as measurements, and sample data is labelled as sample data.
- [ ] The snapshot format still belongs to core: no new fields defined here, and an unknown `schema_version` is an error rather than a guess.
- [ ] No secrets in the bundle, and nothing sensitive in a `VITE_*` variable.
- [ ] Strict TypeScript, with no `any` without a comment saying why.
- [ ] No new dependency, or the reason the existing stack cannot do the job is stated above.

## Not checked, and risks

<!-- What you could not test, what you are unsure of, and what a reviewer
     should look at hardest. Changes to .github/, scripts and lockfiles
     are read line by line, so explain those here. -->

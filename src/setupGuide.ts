export const SETUP_CLOSED_KEY = 'soroban-budget-dashboard:setup-closed';

export function loadSetupClosed(): boolean {
  try {
    return window.localStorage.getItem(SETUP_CLOSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSetupClosed(closed: boolean): void {
  try {
    window.localStorage.setItem(SETUP_CLOSED_KEY, closed ? '1' : '0');
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
}

// The workflow matches the Action's README (v0.2.4, binary-version 0.2.8) and adds the
// history-branch input that writes history.json for the dashboard to read.
export function setupWorkflow(repo: string): string {
  const name = repo.trim() || 'owner/repo';
  return `# Repository: ${name}
name: Budget Gate

on:
  pull_request:
    branches: [ main ]
  push:
    branches: [ main ]

permissions:
  contents: write
  pull-requests: write

jobs:
  budget:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - uses: BudgetGate/soroban-budget-action@v0.2.4
        with:
          fixture-path: budget/fixture.json
          binary-version: 0.2.8
          history-branch: budgetgate-history
`;
}

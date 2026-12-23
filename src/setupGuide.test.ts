import { describe, expect, it } from 'vitest';
import { loadSetupClosed, saveSetupClosed, setupWorkflow } from './setupGuide';

describe('setup guide', () => {
  it('fills the repository into the workflow with the history branch', () => {
    const workflow = setupWorkflow('owner/repo');
    expect(workflow).toContain('# Repository: owner/repo');
    expect(workflow).toContain('BudgetGate/soroban-budget-action@');
    expect(workflow).toContain('history-branch: budgetgate-history');
    expect(workflow).toContain('contents: write');
  });

  it('keeps the closed choice in this browser', () => {
    window.localStorage.clear();
    expect(loadSetupClosed()).toBe(false);
    saveSetupClosed(true);
    expect(loadSetupClosed()).toBe(true);
  });
});

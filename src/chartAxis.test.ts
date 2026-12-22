import { describe, expect, it } from 'vitest';
import { chartMargin, COMMIT_AXIS, commitTick, isNarrowChart, MIN_DOT_SPACING_PX, NARROW_CHART_PX, showsDots } from './chartAxis';

describe('commit axis (#60)', () => {
  it('always keeps the first and the last label and sets the gap between labels', () => {
    expect(COMMIT_AXIS).toEqual({ interval: 'preserveStartEnd', minTickGap: 8 });
  });

  it('labels a snapshot without a commit as the tables do', () => {
    expect(commitTick('')).toBe('not recorded');
    expect(commitTick('abc1234')).toBe('abc1234');
  });
});

describe('narrow charts', () => {
  it.each([
    [null, false],
    [NARROW_CHART_PX - 1, true],
    [NARROW_CHART_PX, false],
    [1280, false],
    [0, true],
  ])('width %s is narrow: %s', (width, narrow) => {
    expect(isNarrowChart(width)).toBe(narrow);
  });

  it('gives a narrow chart no left margin for the unit label', () => {
    expect(chartMargin(true).left).toBe(0);
    expect(chartMargin(false)).toEqual({ top: 10, right: 30, left: 20, bottom: 10 });
  });
});

describe('dots on dense charts', () => {
  it.each([
    // Not measured yet: dots, as before.
    [null, 200, true],
    [1280, 60, true],
    [1280, 200, false],
    [300, 30, true],
    [300, 31, false],
    // Spacing exactly at the limit still gets dots.
    [MIN_DOT_SPACING_PX * 50, 50, true],
    [MIN_DOT_SPACING_PX * 50 - 1, 50, false],
    // A single point or none is never dense.
    [10, 1, true],
    [0, 0, true],
  ])('width %s with %s points shows dots: %s', (width, points, dots) => {
    expect(showsDots(width, points)).toBe(dots);
  });
});

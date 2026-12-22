// How each chart's vertical axis is drawn. Every metric is a count (instructions, bytes,
// entries), so values are whole numbers that are never negative.
export type AxisMode = 'zero' | 'fit' | 'log';

export const AXIS_MODES: AxisMode[] = ['zero', 'fit', 'log'];

// Starting at zero is the default: these are costs against fixed network limits, so the size of a
// change should look like its share of the total. Fitting the data is one click away.
export const DEFAULT_AXIS_MODE: AxisMode = 'zero';

export interface Axis {
  domain: [number, number];
  ticks: number[];
}

// Above this ratio between the largest value and the median, the largest value flattens the rest.
export const EXTREME_RATIO = 20;

function measured(values: (number | null)[]): number[] {
  return values.filter((v): v is number => v !== null && Number.isFinite(v));
}

// A step of 1, 2 or 5 times a power of ten, at least `raw`. With fractions, the step may be
// below 1, so a percentage share such as 0.75 keeps its decimals.
export function niceStep(raw: number, fractional = false): number {
  if (!(raw > 0)) return fractional ? 0.1 : 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
  return fractional ? step : Math.max(1, Math.round(step));
}

function linearTicks(low: number, high: number, step: number): number[] {
  const ticks: number[] = [];
  for (let i = 0; low + i * step <= high + step / 1e6; i++) ticks.push(Number((low + i * step).toPrecision(12)));
  return ticks;
}

// About four steps from `low` to the values' top, with at least one step of room above the
// highest value and, when fitting, below the lowest. Never below zero.
function linearAxis(min: number, max: number, fromZero: boolean, fractional: boolean): Axis {
  if (min === max) {
    if (max === 0) return { domain: [0, 1], ticks: [0, 1] };
    if (fromZero) {
      const step = niceStep(max / 4, fractional);
      const high = (Math.floor(max / step) + 1) * step;
      return { domain: [0, high], ticks: linearTicks(0, high, step) };
    }
    // A flat series sits in the middle, with a range of about a tenth of its value.
    const step = niceStep(max / 20, fractional);
    const low = Math.max(0, (Math.floor(max / step) - 2) * step);
    const high = (Math.ceil(max / step) + 2) * step;
    return { domain: [low, high], ticks: linearTicks(low, high, step) };
  }
  const low = fromZero ? 0 : min;
  const step = niceStep((max - low) / 4, fractional);
  const top = (Math.floor(max / step) + 1) * step;
  const bottom = fromZero ? 0 : Math.max(0, (Math.ceil(min / step) - 1) * step);
  return { domain: [bottom, top], ticks: linearTicks(bottom, top, step) };
}

// Powers of ten from the lowest value's decade to the highest's, with 0 first when a value is 0.
// With a 0, the powers start at 10: on this scale 1 sits too close to 0 for both labels to fit.
function logAxis(min: number, max: number): Axis {
  const positiveMin = min > 0 ? min : 10;
  const low = 10 ** Math.floor(Math.log10(positiveMin));
  const high = 10 ** Math.ceil(Math.log10(Math.max(max, 1)));
  const ticks: number[] = min === 0 ? [0] : [];
  for (let v = low; v <= high; v *= 10) ticks.push(v);
  return { domain: [min === 0 ? 0 : low, high], ticks };
}

// The axis for the measured values in `values` (null is a gap: not reported). `null` when
// nothing was measured, so the chart can say so instead of drawing an empty axis.
export function computeAxis(values: (number | null)[], mode: AxisMode, fractional = false): Axis | null {
  const v = measured(values);
  if (v.length === 0) return null;
  const min = Math.min(...v);
  const max = Math.max(...v);
  if (mode === 'log' && logUseful(values)) return logAxis(min, max);
  return linearAxis(min, max, mode !== 'fit', fractional);
}

// A logarithmic scale only helps when the values span at least a factor of ten.
export function logUseful(values: (number | null)[]): boolean {
  const v = measured(values);
  const positive = v.filter(x => x > 0);
  if (positive.length === 0) return false;
  const max = Math.max(...positive);
  const floor = v.some(x => x === 0) ? 1 : Math.min(...positive);
  return max >= 10 * floor;
}

// True when one value is so far above the median that a linear axis flattens the others.
export function hasExtremeValue(values: (number | null)[]): boolean {
  const v = measured(values).sort((a, b) => a - b);
  if (v.length < 3) return false;
  const middle = v.length / 2;
  const median = v.length % 2 ? v[Math.floor(middle)] : (v[middle - 1] + v[middle]) / 2;
  return v[v.length - 1] > EXTREME_RATIO * Math.max(median, 1);
}

export type AxisModes = Record<string, AxisMode>;

const STORAGE_KEY = 'budgetgate.axisModes';

// The modes saved in this browser. Anything unreadable or unknown falls back to the default.
export function loadAxisModes(): AxisModes {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, mode]) => AXIS_MODES.includes(mode as AxisMode)),
    ) as AxisModes;
  } catch {
    return {};
  }
}

export function saveAxisModes(modes: AxisModes): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(modes));
  } catch {
    // Storage can be full or blocked; the choice then lasts for this visit only.
  }
}

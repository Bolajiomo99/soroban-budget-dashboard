import { useContext } from 'react';
import { TrendingDown } from 'lucide-react';
import type { SteadyFall } from '../improvements';
import { formatChange, METRIC_UNITS, numberFormatter } from '../numbers';
import { NumberSettingsContext } from '../numberContext';
import { STEADY_FALL_TOTAL_PCT, STEADY_FALLS } from '../trends';
import { useI18n } from '../i18n';
import FallNote from './FallNote';
import { Num } from './Num';

// Metrics that fell over several commits, below the trend alerts and never styled as a warning (#121).
function SteadyFalls({ falls, onSelect }: { falls: SteadyFall[]; onSelect: (name: string) => void }) {
  const { t } = useI18n();
  const settings = useContext(NumberSettingsContext);
  if (falls.length === 0) return null;
  return (
    <section aria-label={t('falls.steady')} className="mt-6 border-t border-accent/30 pt-4">
      <h3 className="flex items-center gap-2 text-xs font-bold tracking-widest uppercase text-accent mb-3">
        <TrendingDown aria-hidden="true" className="w-4 h-4" />
        {t('falls.steady')}
      </h3>
      <ul className="space-y-3">
        {falls.map(fall => {
          const format = numberFormatter(fall.values, METRIC_UNITS[fall.metric], settings);
          return (
            <li key={`${fall.metric}:${fall.name}`} className="text-xs text-accent/80 leading-relaxed border-l-2 border-accent/50 pl-3">
              <button type="button" onClick={() => onSelect(fall.name)} className="text-accent font-bold hover:underline" aria-label={t('alerts.showHistory', { name: fall.name })}>
                ▼ {fall.name}
              </button>
              <p>
                {t('falls.steadyLine', { metric: t(`metric.${fall.metric}`), count: fall.values.length - 1, pct: formatChange(fall.totalPct) ?? '' })}
                {fall.returnTo && <> <FallNote returnTo={fall.returnTo} after={fall.values[fall.values.length - 1]} metric={fall.metric} /></>}
              </p>
              <p className="text-accent/70">
                {fall.values.map((value, i) => (
                  <span key={i}>{i > 0 && ' → '}<Num shown={format(value)} /> ({fall.commits[i] || t('alerts.noCommit')})</span>
                ))}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-accent/70 mt-3">{t('falls.steadyRule', { count: STEADY_FALLS, limit: STEADY_FALL_TOTAL_PCT })} {t('falls.caution')}</p>
    </section>
  );
}

export default SteadyFalls;

import { TrendingDown } from 'lucide-react';
import type { Fall } from '../improvements';
import { copiedNumber, formatChange, METRIC_UNITS } from '../numbers';
import { IMPROVEMENT_LIMIT_PCT } from '../trends';
import { useI18n } from '../i18n';
import FallNote from './FallNote';

const MAX_LISTED = 3;

interface LatestFallsProps {
  falls: Fall[];
  // With a regression this part stays small and quiet, so the regression is what a reader sees first.
  quiet: boolean;
  onSelect: (name: string) => void;
}

// The part of the regression card that names falls since the previous snapshot (#121).
function LatestFalls({ falls, quiet, onSelect }: LatestFallsProps) {
  const { t, language } = useI18n();
  if (falls.length === 0) return null;
  const listed = falls.slice(0, MAX_LISTED);
  const more = falls.length - listed.length;
  return (
    <section aria-label={t('falls.latest')} className="relative z-10 mt-3 border-t border-accent/30 pt-3">
      <h4 className={`flex items-center gap-2 uppercase tracking-widest text-accent ${quiet ? 'text-[10px]' : 'text-sm font-bold'}`}>
        <TrendingDown aria-hidden="true" className={quiet ? 'w-3 h-3' : 'w-5 h-5'} />
        {t(falls.every(fall => fall.returnTo) ? 'falls.latestReturn' : 'falls.latest')}
      </h4>
      <ul className="mt-2 space-y-2">
        {listed.map(fall => (
          <li key={`${fall.metric}:${fall.name}`} className={`leading-relaxed text-ink ${quiet ? 'text-[10px]' : 'text-xs'}`}>
            <span aria-hidden="true" className="text-accent">▼ </span>
            <button
              type="button"
              onClick={() => onSelect(fall.name)}
              aria-label={t('alerts.showHistory', { name: fall.name })}
              className="text-accent font-bold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {fall.name}
            </button>{' '}
            {t(`metric.${fall.metric}`)} {copiedNumber(fall.before, METRIC_UNITS[fall.metric], language)} → {copiedNumber(fall.after, METRIC_UNITS[fall.metric], language)} ({formatChange(fall.pct)})
            {fall.returnTo && <>. <FallNote returnTo={fall.returnTo} after={fall.after} metric={fall.metric} /></>}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-[10px] text-accent uppercase mt-2">{t('falls.more', { count: more })}</p>}
      <p className="text-[10px] text-accent/70 mt-2">{t('falls.latestRule', { limit: IMPROVEMENT_LIMIT_PCT })} {t('falls.caution')}</p>
    </section>
  );
}

export default LatestFalls;

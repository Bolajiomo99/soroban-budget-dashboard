import { memo, useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import type { Snapshot } from '../api';
import { bestFalls } from '../improvements';
import type { PastFall } from '../improvements';
import { copiedNumber, formatChange, METRIC_UNITS } from '../numbers';
import { IMPROVEMENT_LIMIT_PCT } from '../trends';
import { useI18n } from '../i18n';
import FallNote from './FallNote';

const FIRST = 5;
const TH = 'px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-accent/70';

function Meaning({ fall }: { fall: PastFall }) {
  const { t } = useI18n();
  return (
    <>
      {fall.returnTo ? <FallNote returnTo={fall.returnTo} after={fall.after} metric={fall.metric} /> : t('falls.newLow')}
      {fall.undone && <span className="block">↑ {t('falls.undone', { commit: fall.undoneCommit || t('common.notRecorded') })}</span>}
    </>
  );
}

interface BestFallsProps {
  snapshots: Snapshot[];
  // Opens the function's history at the commit of the fall.
  onOpen: (name: string, commit: string) => void;
}

// The largest falls of the whole history (#121), the counterpart of the cost jump list.
function BestFalls({ snapshots, onOpen }: BestFallsProps) {
  const { t, language } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const falls = useMemo(() => bestFalls(snapshots), [snapshots]);
  const shown = showAll ? falls : falls.slice(0, FIRST);
  if (snapshots.length < 2) return null;

  return (
    <section aria-label={t('falls.title')} className="glass-panel p-6 mb-8 font-mono border border-accent/30">
      <div className="flex items-center gap-2 text-accent mb-4">
        <TrendingDown aria-hidden="true" className="w-5 h-5" />
        <h2 className="text-sm font-bold tracking-widest uppercase">{t('falls.title')}</h2>
      </div>
      <p className="text-xs text-accent/80 leading-relaxed mb-4">
        {t('falls.rule', { limit: IMPROVEMENT_LIMIT_PCT })} {t('falls.caution')}
      </p>
      {falls.length === 0 ? (
        <p className="text-xs text-accent/80">{t('falls.none', { limit: IMPROVEMENT_LIMIT_PCT })}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-mono">
              <caption className="sr-only">{t('falls.title')}</caption>
              <thead>
                <tr className="border-b border-accent/20">
                  <th scope="col" className={`${TH} text-left`}>{t('falls.commit')}</th>
                  <th scope="col" className={`${TH} text-left`}>{t('falls.function')}</th>
                  <th scope="col" className={`${TH} text-left`}>{t('falls.metric')}</th>
                  <th scope="col" className={`${TH} text-right`}>{t('falls.before')}</th>
                  <th scope="col" className={`${TH} text-right`}>{t('falls.after')}</th>
                  <th scope="col" className={`${TH} text-right`}>{t('falls.change')}</th>
                  <th scope="col" className={`${TH} text-left`}>{t('falls.meaning')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(fall => (
                  <tr key={`${fall.metric}:${fall.commit}:${fall.generatedAt}:${fall.name}`} className="border-b border-accent/10 hover:bg-accent/5">
                    <td className="px-3 py-2 text-xs text-ink whitespace-nowrap">{fall.commit || t('common.notRecorded')}</td>
                    <td className="px-3 py-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpen(fall.name, fall.commit)}
                        className="text-accent font-bold hover:underline"
                        aria-label={t('falls.open', { name: fall.name, commit: fall.commit || t('common.notRecorded') })}
                      >
                        {fall.name}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-xs text-accent/80 whitespace-nowrap">{t(`metric.${fall.metric}`)}</td>
                    <td className="px-3 py-2 text-xs text-right tabular-nums text-ink whitespace-nowrap">{copiedNumber(fall.before, METRIC_UNITS[fall.metric], language)}</td>
                    <td className="px-3 py-2 text-xs text-right tabular-nums text-ink whitespace-nowrap">{copiedNumber(fall.after, METRIC_UNITS[fall.metric], language)}</td>
                    <td className="px-3 py-2 text-xs text-right text-accent whitespace-nowrap">▼ {formatChange(fall.pct)}</td>
                    <td className="px-3 py-2 text-xs text-accent/80 min-w-56"><Meaning fall={fall} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {falls.length > FIRST && (
            <button type="button" onClick={() => setShowAll(all => !all)} className="glass-button mt-3 px-3 py-2 text-xs uppercase">
              {showAll ? t('falls.showFirst', { count: FIRST }) : t('falls.showAll', { count: falls.length })}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export default memo(BestFalls);
